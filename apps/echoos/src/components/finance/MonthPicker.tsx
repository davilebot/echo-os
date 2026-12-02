import Link from 'next/link';

import { Icon } from '@/components/icons';
import { addMonths, monthKey, monthLabel } from '@/lib/finance';
import { todayISO } from '@/lib/format';

/** Mês anterior, o mês e o próximo. "Hoje" volta ao mês atual quando se navegou. */
export function MonthPicker({ month, path, extra }: { month: string; path: string; extra?: Record<string, string | undefined> }) {
  const href = (m: string) => {
    const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(extra ?? {}).filter(([, v]) => v)), mes: m } as Record<string, string>);
    return `${path}?${q}`;
  };
  const current = monthKey(todayISO());
  const btn = 'grid size-8 place-items-center rounded-full text-fg-3 hover:bg-fill-soft hover:text-fg';
  return (
    <div className="flex items-center gap-1">
      <Link href={href(addMonths(month, -1))} aria-label="Mês anterior" className={btn} scroll={false}>
        <Icon name="voltar" className="size-4" />
      </Link>
      <span className="min-w-[148px] text-center text-[13.5px] font-semibold tabular-nums">{monthLabel(month)}</span>
      <Link href={href(addMonths(month, 1))} aria-label="Próximo mês" className={btn} scroll={false}>
        <Icon name="chevron" className="size-4" />
      </Link>
      {month !== current ? (
        <Link href={href(current)} className="ml-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-fg-3 hover:bg-fill-soft hover:text-fg" scroll={false}>
          Mês atual
        </Link>
      ) : null}
    </div>
  );
}
