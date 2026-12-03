import Link from 'next/link';

import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { shortDate } from '@/lib/format';

export type Track = {
  id: number;
  name: string;
  audience: 'responsavel' | 'gestor';
  cycle: number;
  ended?: boolean;
  assignee: string | null;
  steps: Array<{ id: number; kind: 'passo' | 'decisao' | 'repetir'; title: string; delayDays: number; jumpTo: number | null; state: string; taskId: number | null; dueOn: string | null; answer: 'sim' | 'nao' | null }>;
};

/**
 * A trilha da rotina no cliente: o que já foi feito, o que está aberto agora e
 * o que vem depois, na ordem. Decisões mostram a resposta; "repetir" mostra o ciclo.
 */
export function RoutineTrack({ track, href }: { track: Track; href: (taskId: number) => string }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <b className="font-semibold">{track.name}</b>
        <span className="text-fg-3">{track.audience === 'gestor' ? 'rotina do gestor' : 'rotina do responsável'}{track.assignee ? ` · ${track.assignee}` : ''}</span>
        {track.ended ? <span className="ml-auto rounded-full bg-fill px-2 text-[11.5px] text-fg-2">Rotina encerrada</span> : track.cycle > 1 ? <span className="ml-auto text-fg-3">ciclo {track.cycle}</span> : null}
      </div>
      <div className="flex flex-wrap gap-x-3 text-[11.5px] text-fg-4">
        <span>● agora</span><span>○ previsto, com data</span><span>+3d: ainda não criado, nasce 3 dias depois do anterior</span>
      </div>
      <ol className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
        {track.steps.map((st, i) => {
          if (track.ended && !st.taskId) return null;
          const body = (
            <>
              <span
                className={cx(
                  'grid size-5 shrink-0 place-items-center rounded-full text-[10.5px] font-semibold',
                  st.state === 'feito' ? 'bg-ok text-white' : st.state === 'aberto' ? 'bg-pri text-pri-fg' : st.state === 'previsto' ? 'bg-surface text-fg-2 ring-1 ring-line' : 'bg-fill text-fg-3',
                  st.kind === 'decisao' && 'rotate-45 rounded-[4px]',
                )}
              >
                <span className={cx(st.kind === 'decisao' && '-rotate-45')}>{st.state === 'feito' ? '✓' : i + 1}</span>
              </span>
              <span className={cx('min-w-0 flex-1 truncate', st.state === 'futuro' && 'text-fg-3', st.state === 'previsto' && 'text-fg-2')}>
                {st.kind === 'repetir' ? (
                  <span className="inline-flex items-center gap-1.5"><Icon name="setas" className="size-3.5" /> Próximo ciclo: volta ao passo {st.jumpTo} depois de {st.delayDays} dias</span>
                ) : (
                  st.title
                )}
              </span>
              {st.answer ? <span className="shrink-0 text-[12px] text-fg-3">{st.answer === 'sim' ? 'Sim' : 'Não'}</span> : null}
              {st.kind !== 'repetir' ? <span className="shrink-0 text-[12px] text-fg-4 tabular-nums">{st.dueOn ? shortDate(st.dueOn) : `+${st.delayDays}d`}</span> : null}
            </>
          );
          const cls = cx('flex min-h-8 items-center gap-2.5 rounded-ctl px-2 text-[13px]', st.state === 'aberto' && 'bg-accent-soft/60');
          return <li key={st.id}>{st.taskId ? <Link href={href(st.taskId)} scroll={false} className={cx(cls, 'hover:bg-hover')}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
        })}
      </ol>
    </div>
  );
}
