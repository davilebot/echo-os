'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

import { addStep, deleteStep, moveStep } from '@/app/(app)/service-actions';
import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { shortDate } from '@/lib/format';
import { cycleOf, days, repeatLabel, Inserter, KIND, previewDates, StepForm, type EditorStep, type Option, type Run } from './routine-parts';

/* Geometria do canvas, em px na escala 1. */
const W = 236;
const H = 116;
const GAP = 112;
const START_W = 168;
const PAD_X = 56;
const LANE = 46;
const PAD_Y = 40;

type Arc = { from: number; to: number; side: 'baixo' | 'cima'; label: string; depth: number };

/**
 * A rotina como canvas: os passos em linha, da esquerda para a direita, ligados
 * por setas com o prazo de cada um. O "não" de uma decisão desce e volta (ou
 * pula) por baixo; o "repetir" fecha o ciclo por cima. Clicar num passo abre a
 * edição ao lado. Arrasta o fundo para andar; os botões dão zoom.
 */
export function RoutineCanvas({ routineId, steps, types, people, who, run, others = [] }: { routineId: number; steps: EditorStep[]; types: Option[]; people: Option[]; who: string; run: Run; others?: Option[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const preview = useMemo(() => previewDates(steps), [steps]);
  const index = (id: number | null) => steps.findIndex((s) => s.id === id);

  // Arcos: "não" por baixo, "repetir" por cima. O mais curto fica mais perto da linha.
  const arcs = useMemo(() => {
    const raw: Omit<Arc, 'depth'>[] = [];
    steps.forEach((st, i) => {
      const j = index(st.jumpToStepId);
      if (st.kind === 'decisao' && j >= 0) raw.push({ from: i, to: j, side: 'baixo', label: 'Não' });
      if (st.kind === 'repetir' && j >= 0) raw.push({ from: i, to: j, side: 'cima', label: `Novo ciclo ${repeatLabel(st)}` });
    });
    const out: Arc[] = [];
    for (const side of ['baixo', 'cima'] as const) {
      raw.filter((a) => a.side === side).sort((a, b) => Math.abs(a.from - a.to) - Math.abs(b.from - b.to)).forEach((a, k) => out.push({ ...a, depth: k + 1 }));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps]);

  const above = Math.max(0, ...arcs.filter((a) => a.side === 'cima').map((a) => a.depth));
  const belowArcs = Math.max(0, ...arcs.filter((a) => a.side === 'baixo').map((a) => a.depth));
  const endsBelow = steps.some((s) => s.kind === 'decisao' && !s.jumpToStepId);
  const below = Math.max(belowArcs, endsBelow ? 1 : 0);
  const top = PAD_Y + above * LANE + (above ? 28 : 8);
  const last = steps.at(-1);
  const hasEnd = !last || last.kind !== 'repetir';
  const xOf = (i: number) => PAD_X + START_W + GAP + i * (W + GAP);
  const width = xOf(steps.length) + (hasEnd ? 120 : 0) + PAD_X - (hasEnd ? 0 : GAP);
  const height = top + H + below * LANE + (below ? 48 : 24) + PAD_Y;
  const mid = top + H / 2;
  // Faixas de fundo: o que roda uma vez e o trecho que se repete.
  const cycle = cycleOf(steps);
  const bands = cycle
    ? [
        ...(cycle.start > 0 ? [{ x1: xOf(0) - 28, x2: xOf(cycle.start) - GAP / 2 - 6, label: 'Uma vez, no começo', tone: 'once' as const }] : []),
        { x1: xOf(cycle.start) - (cycle.start > 0 ? GAP / 2 - 6 : 28), x2: xOf(cycle.end) + W + 28, label: `Ciclo, repete ${cycle.label}`, tone: 'cycle' as const },
      ]
    : [];

  // Ajusta o zoom para caber na largura na primeira vez.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const fit = Math.min(1, Math.max(0.8, (el.clientWidth - 8) / width));
    setZoom(Number(fit.toFixed(2)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, a')) return;
    const el = scroller.current!;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    el.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const el = scroller.current!;
    el.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
    el.scrollTop = drag.current.top - (e.clientY - drag.current.y);
  };
  const onUp = () => (drag.current = null);

  const sel = steps.find((s) => s.id === selected) ?? null;
  const selIndex = sel ? steps.indexOf(sel) : -1;

  // Os rótulos e botões ficam em HTML por cima do SVG, na mesma escala.
  const edges: Array<{ x1: number; x2: number; label: string; sub?: string; after: number }> = [];
  if (steps.length) edges.push({ x1: PAD_X + START_W, x2: xOf(0), label: `+${days(steps[0].delayDays)}`, after: -1 });
  steps.forEach((st, i) => {
    if (st.kind === 'repetir') return;
    const next = steps[i + 1];
    const x2 = next ? xOf(i + 1) : xOf(i) + W + GAP;
    edges.push({ x1: xOf(i) + W, x2, label: next && next.kind !== 'repetir' ? `+${days(next.delayDays)}` : '', sub: st.kind === 'decisao' ? 'Sim' : undefined, after: st.position });
  });

  const arcPath = (a: Arc) => {
    const r = 14;
    const x1 = xOf(a.from) + W / 2 + (a.side === 'baixo' ? 18 : 0);
    const x2 = xOf(a.to) + W / 2 - (a.side === 'baixo' ? 18 : 0);
    const y0 = a.side === 'baixo' ? top + H : top;
    const yl = a.side === 'baixo' ? top + H + a.depth * LANE : top - a.depth * LANE;
    const dy = a.side === 'baixo' ? r : -r;
    const dx = x2 > x1 ? r : -r;
    return `M ${x1} ${y0} V ${yl - dy} Q ${x1} ${yl} ${x1 + dx} ${yl} H ${x2 - dx} Q ${x2} ${yl} ${x2} ${yl - dy} V ${y0 + (a.side === 'baixo' ? 6 : -6)}`;
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <div className="relative h-[clamp(400px,54vh,580px)] min-w-0 overflow-hidden rounded-card bg-surface shadow-surface">
        <div
          ref={scroller}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className="canvas-dots flex h-full cursor-grab overflow-auto active:cursor-grabbing"
        >
          <div className="my-auto shrink-0" style={{ width: width * zoom + (sel ? 380 : 0), height: height * zoom }}>
            <div className="relative origin-top-left" style={{ width, height, transform: `scale(${zoom})` }}>
              {bands.map((b) => (
                <div key={b.label} className={cx('absolute rounded-[22px]', b.tone === 'cycle' ? 'bg-blue-soft ring-1 ring-blue-mark/20' : 'bg-fill/50 border border-dashed border-line')} style={{ left: b.x1, width: b.x2 - b.x1, top: 12, height: height - 24 }}>
                  <span className={cx('absolute top-3 left-4 flex items-center gap-1.5 text-[11px] font-medium tracking-[0.06em] uppercase', b.tone === 'cycle' ? 'text-blue' : 'text-fg-3')}>
                    {b.tone === 'cycle' ? <Icon name="relogio" className="size-3.5" /> : null}
                    {b.label}
                  </span>
                </div>
              ))}
              <svg width={width} height={height} className="absolute inset-0 overflow-visible" aria-hidden>
                <defs>
                  <marker id="seta" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-4)" />
                  </marker>
                  <marker id="seta-nao" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--lilac)" />
                  </marker>
                  <marker id="seta-ciclo" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--blue)" />
                  </marker>
                </defs>
                {edges.map((e, k) => (
                  <line key={k} x1={e.x1} y1={mid} x2={e.x2 - 4} y2={mid} stroke="var(--text-4)" strokeWidth={1.5} markerEnd="url(#seta)" />
                ))}
                {arcs.map((a, k) => (
                  <path key={k} d={arcPath(a)} fill="none" stroke={a.side === 'baixo' ? 'var(--lilac)' : 'var(--blue)'} strokeWidth={1.5} strokeDasharray={a.side === 'cima' ? '5 5' : undefined} markerEnd={a.side === 'baixo' ? 'url(#seta-nao)' : 'url(#seta-ciclo)'} />
                ))}
                {steps.map((st, i) =>
                  st.kind === 'decisao' && !st.jumpToStepId ? <line key={`fim${st.id}`} x1={xOf(i) + W / 2 + 18} y1={top + H} x2={xOf(i) + W / 2 + 18} y2={top + H + LANE - 14} stroke="var(--lilac)" strokeWidth={1.5} /> : null,
                )}
              </svg>

              {/* Início */}
              <div className="absolute flex items-center gap-2 rounded-full bg-accent-soft px-4 text-[12.5px] font-medium text-accent" style={{ left: PAD_X, top: mid - 20, width: START_W, height: 40 }}>
                <Icon name="contrato" className="size-4 shrink-0" />
                <span className="truncate">Entra no contrato</span>
              </div>

              {/* Rótulos e inserção nas setas */}
              {edges.map((e, k) => (
                <div key={k} className="absolute flex flex-col items-center" style={{ left: e.x1, width: e.x2 - e.x1, top: mid - 36 }}>
                  <span className="h-5 text-[11.5px] whitespace-nowrap text-fg-3 tabular-nums">{e.label}</span>
                  <div className="relative z-10 mt-2.5">
                    <Inserter compact label="Adicionar aqui" onAdd={(kind) => run(() => addStep(routineId, e.after, kind))} />
                  </div>
                  {e.sub ? <span className="mt-1.5 text-[11.5px] font-medium text-lilac">{e.sub}</span> : null}
                </div>
              ))}

              {/* Rótulos dos arcos */}
              {arcs.map((a, k) => {
                const x1 = xOf(a.from) + W / 2;
                const x2 = xOf(a.to) + W / 2;
                const y = a.side === 'baixo' ? top + H + a.depth * LANE : top - a.depth * LANE;
                return (
                  <span key={k} className={cx('absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap', a.side === 'baixo' ? 'bg-lilac-soft text-lilac' : 'bg-blue-soft text-blue')} style={{ left: (x1 + x2) / 2, top: y }}>
                    {a.label}
                  </span>
                );
              })}
              {steps.map((st, i) =>
                st.kind === 'decisao' && !st.jumpToStepId ? (
                  <span key={`fim${st.id}`} className="absolute -translate-x-1/2 rounded-full bg-lilac-soft px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap text-lilac" style={{ left: xOf(i) + W / 2 + 18, top: top + H + LANE - 14 }}>
                    Não: encerra
                  </span>
                ) : null,
              )}

              {/* Passos */}
              {steps.map((st, i) => {
                const p = preview.find((x) => x.id === st.id);
                const type = types.find((t) => t.id === st.taskTypeId)?.name;
                const person = st.assignee === 'pessoa' ? people.find((x) => x.id === st.assigneeId)?.name : null;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelected(selected === st.id ? null : st.id)}
                    aria-pressed={selected === st.id}
                    className={cx(
                      'absolute flex cursor-pointer flex-col rounded-[16px] bg-surface p-4 text-left shadow-surface ring-1 transition-shadow hover:shadow-pop',
                      st.kind === 'decisao' ? 'ring-lilac/40' : st.kind === 'repetir' ? 'ring-blue-mark/40' : 'ring-line',
                      selected === st.id && 'ring-2 ring-accent-mark',
                    )}
                    style={{ left: xOf(i), top, width: W, height: H }}
                  >
                    <span className={cx('flex items-center gap-1.5 text-[11px] font-medium tracking-[0.06em] uppercase', st.kind === 'decisao' ? 'text-lilac' : st.kind === 'repetir' ? 'text-blue' : 'text-fg-3')}>
                      <Icon name={KIND[st.kind].icon} className="size-3.5" />
                      {st.kind === 'passo' ? `Passo ${i + 1}` : `${KIND[st.kind].label} · ${i + 1}`}
                      {st.endsOnboarding ? <span className="ml-auto rounded-full bg-ok-soft px-2 text-[10px] tracking-normal text-ok normal-case">fim do onboarding</span> : null}
                    </span>
                    <span className="mt-2 line-clamp-2 text-[14px] leading-snug font-medium">{st.kind === 'repetir' ? `Volta ao passo ${index(st.jumpToStepId) + 1 || 1}` : st.title}</span>
                    <span className="mt-auto truncate text-[12px] text-fg-3">
                      {st.kind === 'repetir' ? repeatLabel(st) : [st.waitForStepId ? 'espera outra rotina' : p ? `Dia ${p.offset}` : null, st.parallel ? 'em paralelo' : null, st.kind === 'passo' ? type : null, person, st.checklist.length ? `${st.checklist.length} no checklist` : null].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                );
              })}

              {hasEnd && steps.length ? (
                <span className="absolute grid place-items-center rounded-full bg-fill px-4 text-[12.5px] text-fg-3" style={{ left: xOf(steps.length - 1) + W + GAP, top: mid - 18, height: 36 }}>
                  Fim
                </span>
              ) : null}
              {!steps.length ? (
                <div className="absolute flex items-center gap-3" style={{ left: PAD_X + START_W + 32, top: mid - 16 }}>
                  <Inserter label="Adicionar o primeiro passo" onAdd={(kind) => run(() => addStep(routineId, -1, kind))} />
                  <span className="text-[13px] text-fg-3">Adicione o primeiro passo</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {sel ? (
          <section aria-label="Editar passo" className="absolute inset-y-3 right-3 z-20 w-[min(380px,calc(100%-24px))] overflow-y-auto rounded-[20px] bg-surface p-6 shadow-pop">
            <div className="mb-5 flex items-center gap-2">
              <span className={cx('flex items-center gap-1.5 text-[11.5px] font-medium tracking-[0.06em] uppercase', sel.kind === 'decisao' ? 'text-lilac' : sel.kind === 'repetir' ? 'text-blue' : 'text-fg-3')}>
                <Icon name={KIND[sel.kind].icon} className="size-3.5" /> {KIND[sel.kind].label} {selIndex + 1}
              </span>
              <span className="ml-auto flex items-center">
                <button type="button" aria-label="Mover para a esquerda" disabled={selIndex === 0} onClick={() => run(() => moveStep(sel.id, -1))} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover disabled:opacity-30">
                  <Icon name="chevron" className="size-3.5 rotate-180" />
                </button>
                <button type="button" aria-label="Mover para a direita" disabled={selIndex === steps.length - 1} onClick={() => run(() => moveStep(sel.id, 1))} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover disabled:opacity-30">
                  <Icon name="chevron" className="size-3.5" />
                </button>
                <button type="button" onClick={() => (setSelected(null), run(() => deleteStep(sel.id)))} className="h-8 cursor-pointer rounded-full px-2.5 text-[12.5px] text-fg-3 hover:bg-hover hover:text-bad">
                  Apagar
                </button>
                <button type="button" aria-label="Fechar" onClick={() => setSelected(null)} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover">
                  <Icon name="fechar" className="size-3.5" />
                </button>
              </span>
            </div>
            <StepForm st={sel} index={selIndex} steps={steps} types={types} people={people} who={who} run={run} others={others} />
          </section>
        ) : null}

        <div className="absolute bottom-4 left-4 flex items-center gap-1 rounded-full bg-surface p-1 shadow-pop">
          <button type="button" aria-label="Diminuir" onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-2 hover:bg-hover">−</button>
          <span className="w-11 text-center text-[12px] text-fg-3 tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Aumentar" onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-2 hover:bg-hover">+</button>
          <button
            type="button"
            onClick={() => {
              const el = scroller.current;
              if (el) setZoom(Number(Math.min(1, Math.max(0.5, (el.clientWidth - 8) / width)).toFixed(2)));
            }}
            className="h-8 cursor-pointer rounded-full px-3 text-[12px] font-medium text-fg-2 hover:bg-hover"
          >
            Ajustar
          </button>
        </div>
      </div>

          <section className="rounded-card bg-surface p-6 shadow-surface">
            <h3 className="caps">Prévia se começasse hoje</h3>
            <ol className="mt-5 grid gap-x-10 gap-y-3 text-[13.5px] md:grid-cols-2 xl:grid-cols-3">
              {preview.length ? (
                preview.map((p) => (
                  <li key={p.id} className="flex items-baseline gap-3">
                    <span className="w-[4.75rem] shrink-0 whitespace-nowrap text-fg-3 tabular-nums">{shortDate(p.date)}</span>
                    <button type="button" onClick={() => setSelected(p.id)} className={cx('min-w-0 cursor-pointer text-left hover:underline', p.kind === 'decisao' && 'text-lilac', p.kind === 'repetir' && 'text-fg-3')}>{p.title}</button>
                  </li>
                ))
              ) : (
                <li className="text-fg-3">Adicione passos para ver as datas.</li>
              )}
            </ol>
            <p className="mt-5 text-[12px] leading-relaxed text-fg-4">Clique num passo do canvas para editar. A prévia supõe resposta sim em cada decisão; na prática, o prazo conta da conclusão real do passo anterior.</p>
          </section>
    </div>
  );
}
