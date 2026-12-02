import { Suspense } from 'react';

import { EntryLine } from '@/components/finance/EntryRows';
import { FilterBar } from '@/components/finance/FilterBar';
import { MonthPicker } from '@/components/finance/MonthPicker';
import { EmptyState } from '@/components/ui';
import { STATUS_LABEL, formOptions, listEntries, monthEnd, monthStart, parseMonth, categoryPath, type EntryStatus, prepareFinance } from '@/lib/finance';
import { money } from '@/lib/format';

export const metadata = { title: 'Lançamentos' };

type Params = { mes?: string; tipo?: string; situacao?: string; categoria?: string; conta?: string; cliente?: string; por?: string };

/** Todos os lançamentos do mês, filtráveis. "Por competência" troca o vencimento pelo mês de referência. */
export default async function LancamentosPage({ searchParams }: { searchParams: Promise<Params> }) {
  await prepareFinance();
  const q = await searchParams;
  const month = parseMonth(q.mes);
  const by = q.por === 'competencia' ? 'competencia' : 'vencimento';
  const [opts, rows] = await Promise.all([
    formOptions(),
    listEntries({
      from: monthStart(month),
      to: monthEnd(month),
      by,
      kind: q.tipo === 'receita' || q.tipo === 'despesa' ? q.tipo : undefined,
      categoryId: Number(q.categoria) || undefined,
      finAccountId: Number(q.conta) || undefined,
      accountId: Number(q.cliente) || undefined,
    }),
  ]);
  const list = q.situacao ? rows.filter((r) => r.status === q.situacao) : rows;
  const live = list.filter((r) => r.status !== 'cancelado');
  const sumIn = live.filter((r) => r.kind === 'receita').reduce((s, r) => s + r.amountCents, 0);
  const sumOut = live.filter((r) => r.kind === 'despesa').reduce((s, r) => s + r.amountCents, 0);

  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-5 px-4 pt-6 pb-32 md:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker month={month} path="/financeiro/lancamentos" extra={{ tipo: q.tipo, situacao: q.situacao, categoria: q.categoria, conta: q.conta, cliente: q.cliente, por: q.por }} />
        <dl className="flex gap-6 text-[12.5px]">
          <div className="grid text-right">
            <dt className="text-fg-3">Receitas</dt>
            <dd className="font-semibold tabular-nums">{money(sumIn)}</dd>
          </div>
          <div className="grid text-right">
            <dt className="text-fg-3">Despesas</dt>
            <dd className="font-semibold tabular-nums">{money(sumOut)}</dd>
          </div>
          <div className="grid text-right">
            <dt className="text-fg-3">Diferença</dt>
            <dd className={`font-semibold tabular-nums ${sumIn - sumOut < 0 ? 'text-bad' : ''}`}>{money(sumIn - sumOut)}</dd>
          </div>
        </dl>
      </div>
      <Suspense>
        <FilterBar
          filters={[
            { name: 'tipo', label: 'Tipo', options: [{ value: 'receita', label: 'Receitas' }, { value: 'despesa', label: 'Despesas' }] },
            { name: 'situacao', label: 'Situação', options: (Object.keys(STATUS_LABEL) as EntryStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] })) },
            { name: 'categoria', label: 'Categoria', options: opts.categories.filter((c) => opts.categories.every((x) => x.parentId !== c.id)).map((c) => ({ value: String(c.id), label: categoryPath(opts.categories, c.id) })) },
            { name: 'conta', label: 'Conta', options: opts.finAccounts.map((a) => ({ value: String(a.id), label: a.label })) },
            { name: 'cliente', label: 'Cliente', options: opts.clients.map((c) => ({ value: String(c.id), label: c.label })) },
            { name: 'por', label: 'Por vencimento', options: [{ value: 'competencia', label: 'Por competência' }] },
          ]}
        />
      </Suspense>
      {list.length ? (
        <section className="rounded-card bg-surface p-2 shadow-surface">
          {list.map((e) => (
            <EntryLine key={e.id} entry={e} />
          ))}
        </section>
      ) : (
        <EmptyState icon="dinheiro" title="Nenhum lançamento aqui" description="Mude o mês ou os filtros. Para lançar uma despesa ou receita, use Novo lançamento ou a tecla N." />
      )}
    </div>
  );
}
