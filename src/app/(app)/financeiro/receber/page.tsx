import { AsaasSync } from '@/components/finance/AsaasSync';
import { EntryLine, Stat } from '@/components/finance/EntryRows';
import { MonthPicker } from '@/components/finance/MonthPicker';
import { NewEntryButton } from '@/components/finance/FinanceProvider';
import { Badge, Card, EmptyState } from '@/components/ui';
import { listEntries, monthEnd, monthStart, parseMonth, type EntryRow, prepareFinance } from '@/lib/finance';
import { addDays, money } from '@/lib/format';

export const metadata = { title: 'Receber' };

/**
 * Quem deve e quanto. As cobranças que vencem no mês agrupadas por cliente,
 * com cobrado, recebido e em aberto lado a lado. O que venceu em meses
 * anteriores e segue em aberto aparece no topo para não sumir quando o mês vira.
 */
export default async function ReceberPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await prepareFinance();
  const month = parseMonth((await searchParams).mes);
  const [rows, older] = await Promise.all([
    listEntries({ kind: 'receita', from: monthStart(month), to: monthEnd(month) }),
    // Por vencimento: uma cobrança de novembro que vence em dezembro é de dezembro para quem cobra.
    listEntries({ kind: 'receita', to: addDays(monthStart(month), -1) }),
  ]);
  const live = rows.filter((r) => r.status !== 'cancelado');
  const late = older.filter((r) => r.status === 'vencido');
  const billed = live.reduce((s, r) => s + r.amountCents, 0);
  const got = live.reduce((s, r) => s + r.paidCents, 0);
  const openSum = live.reduce((s, r) => s + r.openCents, 0);

  const groups = new Map<string, EntryRow[]>();
  for (const r of rows) {
    const k = r.client ?? 'Sem cliente';
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const sorted = [...groups.entries()].sort((a, b) => sumOpen(b[1]) - sumOpen(a[1]) || a[0].localeCompare(b[0]));

  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-6 px-4 pt-6 pb-32 md:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker month={month} path="/financeiro/receber" />
        <div className="flex items-start gap-2">
          {process.env.ASAAS_API_KEY ? <AsaasSync /> : null}
          <NewEntryButton kind="receita" label="Receita avulsa" capsule={false} />
        </div>
      </div>
      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Cobrado no mês" value={money(billed)} hint={`${live.length} cobranças`} />
        <Stat label="Recebido" value={money(got)} hint={billed ? `${Math.round((got / billed) * 100)}% do cobrado` : undefined} />
        <Stat label="Em aberto" value={money(openSum)} tone={live.some((r) => r.status === 'vencido') ? 'bad' : undefined} hint={live.some((r) => r.status === 'vencido') ? 'Há cobrança vencida' : 'Nada vencido'} />
      </section>

      {late.length ? (
        <Card title="Vencidos em meses anteriores" padded={false} actions={<Badge tone="red">{money(late.reduce((s, r) => s + r.openCents, 0))}</Badge>}>
          <div className="p-2">
            {late.map((e) => (
              <EntryLine key={e.id} entry={e} amount="open" />
            ))}
          </div>
        </Card>
      ) : null}

      {sorted.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {sorted.map(([client, list]) => {
            const ok = list.filter((r) => r.status !== 'cancelado');
            return (
              <Card
                key={client}
                padded={false}
                title={client}
                actions={
                  <span className="text-[12.5px] text-fg-3 tabular-nums">
                    {money(ok.reduce((s, r) => s + r.paidCents, 0))} de {money(ok.reduce((s, r) => s + r.amountCents, 0))}
                  </span>
                }
              >
                <div className="p-2">
                  {list.map((e) => (
                    <EntryLine key={e.id} entry={e} />
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="dinheiro" title="Nenhuma cobrança vence neste mês" description="As mensalidades dos contratos ativos aparecem aqui sozinhas no começo de cada mês. Receitas avulsas você lança no botão acima." />
      )}
    </div>
  );
}

const sumOpen = (list: EntryRow[]) => list.reduce((s, r) => s + r.openCents, 0);
