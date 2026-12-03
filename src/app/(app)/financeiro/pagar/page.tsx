import { EntryLine, Stat } from '@/components/finance/EntryRows';
import { MonthPicker } from '@/components/finance/MonthPicker';
import { PayList } from '@/components/finance/PayList';
import { Card, EmptyState } from '@/components/ui';
import { listEntries, monthEnd, monthStart, parseMonth, prepareFinance } from '@/lib/finance';
import { money } from '@/lib/format';

export const metadata = { title: 'Pagar' };

/** O que vence no mês, mais o que ficou atrasado antes. Pagos descem para o fim. */
export default async function PagarPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await prepareFinance();
  const month = parseMonth((await searchParams).mes);
  const rows = await listEntries({ kind: 'despesa', to: monthEnd(month) });
  const inMonth = rows.filter((r) => r.dueOn >= monthStart(month) && r.status !== 'cancelado');
  const openRows = rows.filter((r) => r.openCents > 0);
  const paidRows = inMonth.filter((r) => r.status === 'pago');
  const fixed = inMonth.filter((r) => r.nature === 'fixa').reduce((s, r) => s + r.amountCents, 0);
  const variable = inMonth.filter((r) => r.nature !== 'fixa').reduce((s, r) => s + r.amountCents, 0);

  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-6 px-4 pt-6 pb-32 md:px-10">
      <MonthPicker month={month} path="/financeiro/pagar" />
      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="A pagar" value={money(openRows.reduce((s, r) => s + r.openCents, 0))} tone={openRows.some((r) => r.status === 'vencido') ? 'bad' : undefined} hint={`${openRows.length} em aberto`} />
        <Stat label="Despesas fixas do mês" value={money(fixed)} hint="Assinaturas, equipe, escritório" />
        <Stat label="Despesas variáveis do mês" value={money(variable)} />
      </section>
      {openRows.length ? (
        <PayList entries={openRows} />
      ) : (
        <EmptyState icon="dinheiro" title="Nada a pagar" description="Tudo deste mês está pago. Despesas fixas aparecem aqui sozinhas quando cadastradas em Recorrências." />
      )}
      {paidRows.length ? (
        <Card title="Pagos neste mês" padded={false} actions={<span className="text-[12px] text-fg-3 tabular-nums">{money(paidRows.reduce((s, r) => s + r.amountCents, 0))}</span>}>
          <div className="p-2">
            {paidRows.map((e) => (
              <EntryLine key={e.id} entry={e} />
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
