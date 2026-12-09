import { Badge, cx } from '@/components/ui';
import type { EntryRow } from '@/lib/finance';
import { money, shortDate } from '@/lib/format';
import { EntryOpener } from './FinanceProvider';
import { STATUS_TEXT, STATUS_TONE } from './tones';

/** Uma linha de lançamento: data, o que é, de quem, situação e valor. Clique abre a folha. */
export function EntryLine({ entry, showDate = true, amount = 'total' }: { entry: EntryRow; showDate?: boolean; amount?: 'total' | 'open' }) {
  const who = entry.kind === 'receita' ? entry.client : (entry.supplier ?? entry.client);
  const value = amount === 'open' && entry.status !== 'pago' ? entry.openCents : entry.amountCents;
  // A linha mede a própria largura: nos cartões de meia tela o selo sai e o título respira.
  return (
    <div className="@container">
      <EntryOpener entry={entry} className="flex min-h-[56px] items-center gap-4 rounded-inner px-3 py-2 hover:bg-hover">
        {showDate ? <span className="w-10 shrink-0 sm:w-12 text-[12.5px] text-fg-3 tabular-nums">{shortDate(entry.dueOn)}</span> : null}
        <span className="grid min-w-0 flex-1">
          <span className={cx('truncate text-[13.5px] font-medium', entry.status === 'cancelado' && 'text-fg-4 line-through')}>{entry.title}</span>
          <span className="truncate text-[12px] text-fg-3">
            {[entry.category, who, entry.finAccount].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="hidden shrink-0 @xl:block">
          <Badge tone={STATUS_TONE[entry.status]}>{STATUS_TEXT(entry)}</Badge>
        </span>
        <span className={cx('shrink-0 sm:w-28 text-right text-[13.5px] font-semibold tabular-nums', entry.status === 'cancelado' && 'text-fg-4 line-through')}>
          {entry.kind === 'despesa' ? '− ' : ''}
          {money(value)}
        </span>
      </EntryOpener>
    </div>
  );
}

/** Número grande com rótulo pequeno em cima: o bloco de métrica do financeiro. */
export function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: React.ReactNode; tone?: 'bad' | 'ok' }) {
  return (
    <div className="grid content-start gap-1 rounded-card bg-surface px-6 py-5 shadow-surface">
      <p className="text-[12.5px] text-fg-3">{label}</p>
      <p className={cx('font-display text-[30px] leading-tight font-semibold tracking-[-0.02em] tabular-nums', tone === 'bad' && 'text-bad')}>{value}</p>
      {hint ? <p className="text-[12px] text-fg-4">{hint}</p> : null}
    </div>
  );
}
