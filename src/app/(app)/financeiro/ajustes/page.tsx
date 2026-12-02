import { FinanceSettings } from '@/components/finance/Settings';
import { accountBalances, prepareFinance } from '@/lib/finance';

export const metadata = { title: 'Ajustes do financeiro' };

export default async function FinanceAjustesPage() {
  await prepareFinance();
  const balances = await accountBalances();
  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-6 px-4 pt-6 pb-32 md:px-10">
      <FinanceSettings balances={Object.fromEntries(balances.map((b) => [b.id, b.balanceCents]))} />
    </div>
  );
}
