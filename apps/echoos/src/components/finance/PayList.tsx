'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { settleMany } from '@/app/(app)/financeiro/actions';
import { Badge, Button, Input, cx } from '@/components/ui';
import { useToast } from '@/components/toast';
import type { EntryRow } from '@/lib/finance';
import { money, shortDate, todayISO } from '@/lib/format';
import { useFinance } from './FinanceProvider';
import { STATUS_TEXT, STATUS_TONE } from './tones';

/** Contas a pagar com seleção: marcar várias como pagas de uma vez, pelo valor em aberto. */
export function PayList({ entries }: { entries: EntryRow[] }) {
  const { open } = useFinance();
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<number[]>([]);
  const [date, setDate] = useState(todayISO());
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const total = entries.filter((e) => picked.includes(e.id)).reduce((s, e) => s + e.openCents, 0);
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const all = entries.length > 0 && picked.length === entries.length;

  return (
    <section className="rounded-card bg-surface shadow-surface">
      <div className="flex min-h-[52px] flex-wrap items-center gap-3 border-b border-line-soft px-5 py-2">
        <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px] text-fg-3">
          <input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : entries.map((e) => e.id))} className="size-4 accent-[var(--accent-mark)]" />
          {picked.length ? `${picked.length} selecionadas · ${money(total)}` : 'Selecionar todas'}
        </label>
        {picked.length ? (
          <div className="ml-auto flex items-center gap-2">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data do pagamento" className="h-8 w-[150px]" />
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const r = await settleMany(picked, date);
                  if (!r.ok) return setError(r.error);
                  toast(`${picked.length} ${picked.length === 1 ? 'conta paga' : 'contas pagas'}`);
                  setPicked([]);
                  setError(null);
                  router.refresh();
                })
              }
            >
              Marcar como pagas
            </Button>
          </div>
        ) : null}
      </div>
      {error ? <p role="alert" className="px-5 pt-3 text-[12.5px] text-bad">{error}</p> : null}
      <ul className="p-2">
        {entries.map((e) => (
          <li key={e.id} className={cx('flex min-h-[56px] items-center gap-3 rounded-inner pl-3 hover:bg-hover', picked.includes(e.id) && 'bg-selected')}>
            <input type="checkbox" checked={picked.includes(e.id)} onChange={() => toggle(e.id)} aria-label={`Selecionar ${e.title}`} className="size-4 shrink-0 accent-[var(--accent-mark)]" />
            <button type="button" onClick={() => open(e)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 py-2 pr-3 text-left">
              <span className="w-10 shrink-0 text-[12.5px] sm:w-12 text-fg-3 tabular-nums">{shortDate(e.dueOn)}</span>
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-[13.5px] font-medium">{e.title}</span>
                <span className="truncate text-[12px] text-fg-3">{[e.category, e.supplier, e.finAccount].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="hidden shrink-0 sm:block">
                <Badge tone={STATUS_TONE[e.status]}>{STATUS_TEXT(e)}</Badge>
              </span>
              <span className="shrink-0 sm:w-28 text-right text-[13.5px] font-semibold tabular-nums">{money(e.openCents)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
