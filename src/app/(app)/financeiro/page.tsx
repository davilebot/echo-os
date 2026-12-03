import Link from 'next/link';

import { AccountsCard } from '@/components/finance/Accounts';
import { CashChart, type CashPoint } from '@/components/finance/CashChart';
import { EntryLine, Stat } from '@/components/finance/EntryRows';
import { MonthPicker } from '@/components/finance/MonthPicker';
import { Card } from '@/components/ui';
import { accountBalances, addMonths, cashMovements, listEntries, monthEnd, monthKey, monthLabel, monthStart, mrrAt, parseMonth, prepareFinance } from '@/lib/finance';
import { addDays, money, todayISO } from '@/lib/format';

export const metadata = { title: 'Financeiro' };

const pct = (a: number, b: number) => (b ? `${a >= b ? '+' : '−'}${Math.abs(((a - b) / b) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : null);

/**
 * Visão geral, em caixa: o que entrou e saiu de fato. Quatro números, a
 * evolução de 12 meses, o que vence na semana e o que está atrasado.
 */
export default async function FinanceOverview({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await prepareFinance();
  const month = parseMonth((await searchParams).mes);
  const today = todayISO();
  const first = addMonths(month, -11);
  const [moves, balances, monthEntries, open, mrr, mrrPrev] = await Promise.all([
    cashMovements(monthStart(first), monthEnd(month)),
    accountBalances(),
    listEntries({ from: monthStart(month), to: monthEnd(month) }),
    listEntries({ to: addDays(today, 7) }),
    mrrAt(month),
    mrrAt(addMonths(month, -1)),
  ]);

  const inMonth = moves.filter((m) => monthKey(m.settledOn) === month);
  const received = inMonth.filter((m) => m.kind === 'receita').reduce((s, m) => s + m.amountCents, 0);
  const paid = inMonth.filter((m) => m.kind === 'despesa').reduce((s, m) => s + m.amountCents, 0);
  const cash = balances.filter((b) => b.active && b.kind !== 'cartao').reduce((s, b) => s + b.balanceCents, 0);
  const cards = balances.filter((b) => b.active && b.kind === 'cartao').reduce((s, b) => s + b.balanceCents, 0);

  const live = monthEntries.filter((e) => e.status !== 'cancelado');
  const toReceive = live.filter((e) => e.kind === 'receita').reduce((s, e) => s + e.openCents, 0);
  const toPay = live.filter((e) => e.kind === 'despesa').reduce((s, e) => s + e.openCents, 0);
  const expected = received - paid + toReceive - toPay;

  const points: CashPoint[] = Array.from({ length: 12 }, (_, i) => {
    const key = addMonths(first, i);
    const ms = moves.filter((m) => monthKey(m.settledOn) === key);
    return {
      key,
      label: monthLabel(key, true),
      inCents: ms.filter((m) => m.kind === 'receita').reduce((s, m) => s + m.amountCents, 0),
      outCents: ms.filter((m) => m.kind === 'despesa').reduce((s, m) => s + m.amountCents, 0),
    };
  });

  const pending = open.filter((e) => e.openCents > 0);
  const overdue = pending.filter((e) => e.dueOn < today).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const week = pending.filter((e) => e.dueOn >= today);
  const overdueIn = overdue.filter((e) => e.kind === 'receita').reduce((s, e) => s + e.openCents, 0);
  const change = pct(mrr, mrrPrev);

  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-6 px-4 pt-6 pb-32 md:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker month={month} path="/financeiro" />
        <p className="text-[12.5px] text-fg-3">Regime de caixa: o que de fato entrou e saiu.</p>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Saldo em contas" value={money(cash)} hint={cards ? `Fatura dos cartões: ${money(-cards)}` : 'Bancos, Asaas e caixa'} tone={cash < 0 ? 'bad' : undefined} />
        <Stat label="Recebido no mês" value={money(received)} hint={toReceive ? `Falta receber ${money(toReceive)}` : 'Tudo recebido'} />
        <Stat label="Pago no mês" value={money(paid)} hint={toPay ? `Falta pagar ${money(toPay)}` : 'Tudo pago'} />
        <Stat label="Resultado do mês" value={money(received - paid)} tone={received - paid < 0 ? 'bad' : undefined} hint={`Previsto até o fim: ${money(expected)}`} />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card title="Entradas e saídas, 12 meses">
          <CashChart points={points} current={month} />
        </Card>
        <div className="grid content-start gap-4">
          <div className="grid gap-1 rounded-card bg-surface px-6 py-5 shadow-surface">
            <p className="text-[12.5px] text-fg-3">Receita recorrente (MRR)</p>
            <p className="font-display text-[30px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{money(mrr)}</p>
            <p className="text-[12px] text-fg-4">
              {change ? (
                <>
                  <span className={mrr < mrrPrev ? 'text-bad' : 'text-ok'}>{change}</span> em relação a {monthLabel(addMonths(month, -1), true)}
                </>
              ) : (
                'Contratos mensais ativos'
              )}
            </p>
          </div>
          <AccountsCard balances={balances.filter((b) => b.active)} />
          <div className="grid gap-1 rounded-card bg-surface px-6 py-5 shadow-surface">
            <p className="text-[12.5px] text-fg-3">Clientes em atraso</p>
            <p className={`font-display text-[30px] leading-tight font-semibold tracking-[-0.02em] tabular-nums ${overdueIn ? 'text-bad' : ''}`}>{money(overdueIn)}</p>
            <p className="text-[12px] text-fg-4">
              <Link href="/financeiro/receber" className="hover:text-fg">
                {overdue.filter((e) => e.kind === 'receita').length ? 'Ver quem deve' : 'Ninguém em atraso'}
              </Link>
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Próximos 7 dias" padded={false} actions={<span className="text-[12px] text-fg-3 tabular-nums">{week.length}</span>}>
          <div className="p-2">{week.length ? week.slice(0, 10).map((e) => <EntryLine key={e.id} entry={e} amount="open" />) : <p className="px-4 py-6 text-[13px] text-fg-3">Nada vence nesta semana.</p>}</div>
        </Card>
        <Card title="Atrasados" padded={false} actions={<span className="text-[12px] text-fg-3 tabular-nums">{overdue.length}</span>}>
          <div className="p-2">{overdue.length ? overdue.slice(0, 10).map((e) => <EntryLine key={e.id} entry={e} amount="open" />) : <p className="px-4 py-6 text-[13px] text-fg-3">Nada atrasado.</p>}</div>
        </Card>
      </div>
    </div>
  );
}
