import { Suspense } from 'react';

import { FinanceNav } from '@/components/finance/FinanceNav';
import { FinanceProvider, NewEntryButton } from '@/components/finance/FinanceProvider';
import { PageHeader } from '@/components/ui';
import { formOptions, prepareFinance } from '@/lib/finance';

export const metadata = { title: 'Financeiro' };

/**
 * Financeiro: só diretoria. Ao abrir, garante os previstos do mês atual e do
 * próximo (contratos e recorrências), sem duplicar.
 */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  await prepareFinance();
  const options = await formOptions();
  return (
    <FinanceProvider options={options}>
      <PageHeader title="Financeiro" actions={<NewEntryButton />} />
      <div className="mx-auto w-full max-w-[1180px] px-4 pt-1 md:px-10">
        <Suspense>
          <FinanceNav />
        </Suspense>
      </div>
      {children}
    </FinanceProvider>
  );
}
