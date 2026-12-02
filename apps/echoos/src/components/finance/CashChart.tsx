'use client';

import { useState } from 'react';

import { cx } from '@/components/ui';
import { money } from '@/lib/format';

export type CashPoint = { key: string; label: string; inCents: number; outCents: number };

/**
 * Entradas e saídas por mês, em barras lado a lado sobre a mesma escala.
 * Teal é dinheiro que entrou; cinza, o que saiu. Passar o mouse (ou focar)
 * mostra os valores e o saldo do mês; a tabela escondida serve ao leitor de tela.
 */
export function CashChart({ points, current }: { points: CashPoint[]; current: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...points.flatMap((p) => [p.inCents, p.outCents]));
  const nice = niceCeil(max);
  const ticks = [0, nice / 2, nice];
  const shown = hover ?? points.findIndex((p) => p.key === current);
  const focus = points[shown] ?? points.at(-1)!;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-center gap-4 text-[12px] text-fg-3">
          <span className="flex items-center gap-1.5">
            <i className="size-2.5 rounded-[3px] bg-accent-mark" /> Entradas
          </span>
          <span className="flex items-center gap-1.5">
            <i className="size-2.5 rounded-[3px] bg-fg-3" /> Saídas
          </span>
        </div>
        <p className="text-[12px] text-fg-3 tabular-nums" aria-live="polite">
          <b className="font-semibold text-fg">{focus.label}</b> · entrou {money(focus.inCents)} · saiu {money(focus.outCents)} ·{' '}
          <span className={cx('font-medium', focus.inCents - focus.outCents < 0 ? 'text-bad' : 'text-fg')}>saldo {money(focus.inCents - focus.outCents)}</span>
        </p>
      </div>
      <div className="relative h-[188px] pl-12" aria-hidden>
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 flex items-center" style={{ bottom: `${(t / nice) * 160 + 20}px` }}>
            <span className="w-12 pr-2 text-right text-[10.5px] text-fg-4 tabular-nums">{compact(t)}</span>
            <span className={cx('h-px flex-1', t === 0 ? 'bg-line' : 'bg-line-soft')} />
          </div>
        ))}
        <div className="absolute inset-y-0 right-0 left-12 flex items-end gap-1">
          {points.map((p, i) => (
            <div
              key={p.key}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className={cx('flex h-full flex-1 cursor-default flex-col justify-end rounded-[8px] pb-0 transition-colors', hover === i && 'bg-fill-soft')}
            >
              <div className="flex h-[160px] items-end justify-center gap-[2px]">
                <span className="w-[min(14px,30%)] rounded-t-[4px] bg-accent-mark" style={{ height: `${(p.inCents / nice) * 160}px` }} />
                <span className="w-[min(14px,30%)] rounded-t-[4px] bg-fg-3" style={{ height: `${(p.outCents / nice) * 160}px` }} />
              </div>
              <span className={cx('h-5 pt-1.5 text-center text-[10.5px] leading-none', p.key === current ? 'font-semibold text-fg' : 'text-fg-4')}>{p.label}</span>
            </div>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>Entradas e saídas por mês</caption>
        <thead>
          <tr>
            <th>Mês</th>
            <th>Entradas</th>
            <th>Saídas</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.key}>
              <td>{p.label}</td>
              <td>{money(p.inCents)}</td>
              <td>{money(p.outCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function niceCeil(cents: number): number {
  const v = cents / 100;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= v)! * pow;
  return step * 100;
}

function compact(cents: number): string {
  const v = cents / 100;
  if (v >= 1000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
}
