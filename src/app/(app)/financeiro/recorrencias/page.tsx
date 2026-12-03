import { Stat } from '@/components/finance/EntryRows';
import { Recurrences } from '@/components/finance/Recurrences';
import { monthlyEquivalent, recurrenceList, prepareFinance } from '@/lib/finance';
import { money } from '@/lib/format';

export const metadata = { title: 'Recorrências' };

/** Quanto custa manter a empresa de pé todo mês, e onde está cada assinatura. */
export default async function RecorrenciasPage() {
  await prepareFinance();
  const rows = await recurrenceList();
  const active = rows.filter((r) => r.active);
  const monthlyOut = active.filter((r) => r.kind === 'despesa').reduce((s, r) => s + monthlyEquivalent(r), 0);
  const monthlyIn = active.filter((r) => r.kind === 'receita').reduce((s, r) => s + monthlyEquivalent(r), 0);
  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-6 px-4 pt-6 pb-32 md:px-10">
      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Custo fixo por mês" value={money(monthlyOut)} hint="Anuais divididas por 12" />
        <Stat label="Custo fixo por ano" value={money(monthlyOut * 12)} />
        <Stat label="Receitas fixas fora de contrato" value={money(monthlyIn)} hint="Mensalidades de clientes vêm dos contratos" />
      </section>
      <Recurrences rows={rows} />
    </div>
  );
}
