import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import Link from 'next/link';

import { ClientsNav } from '@/components/clients/ClientsNav';
import { cx } from '@/components/cx';
import { FilterBar } from '@/components/FilterBar';
import { Badge, EmptyState, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { accounts, contractItems, contracts, organizations, people } from '@/db/schema';
import { canSeeMoney, visibleAccountIds } from '@/lib/access';
import { daysBetween, money, shortDate, todayISO } from '@/lib/format';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Contratos' };

const STATUS = { ativo: { label: 'Ativo', tone: 'green' }, pausado: { label: 'Pausado', tone: 'amber' }, encerrado: { label: 'Encerrado', tone: 'gray' }, rascunho: { label: 'Rascunho', tone: 'gray' } } as const;

/** Todos os contratos da carteira: vigência, mensalidade, cobrança e renovação. */
export default async function ContratosPage({ searchParams }: { searchParams: Promise<{ responsavel?: string; situacao?: string; vence?: string; q?: string }> }) {
  const me = await getMe();
  const { responsavel, situacao, vence, q } = await searchParams;
  const term = q?.trim().toLocaleLowerCase('pt-BR');
  const ids = await visibleAccountIds(me);
  const today = todayISO();
  const money$ = canSeeMoney(me);
  const all = await db
    .select({
      id: contracts.id,
      accountId: contracts.accountId,
      client: organizations.tradeName,
      ownerId: accounts.ownerId,
      owner: people.name,
      status: contracts.status,
      startOn: contracts.startOn,
      endOn: contracts.endOn,
      autoRenew: contracts.autoRenew,
      billingDay: contracts.billingDay,
      monthly: sql<number>`coalesce((select sum(i.amount_cents) from ${contractItems} i where i.contract_id = ${contracts.id} and i.billing = 'mensal' and (i.end_on is null or i.end_on >= ${today})), 0)::int`,
      services: sql<number>`(select count(*) from ${contractItems} i where i.contract_id = ${contracts.id} and (i.end_on is null or i.end_on >= ${today}))::int`,
    })
    .from(contracts)
    .innerJoin(accounts, eq(accounts.id, contracts.accountId))
    .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
    .innerJoin(people, eq(people.id, accounts.ownerId))
    .where(and(ids === 'all' ? undefined : inArray(contracts.accountId, ids.length ? ids : [0])))
    .orderBy(sql`case ${contracts.status} when 'ativo' then 0 when 'pausado' then 1 else 2 end`, sql`${contracts.endOn} nulls last`, desc(contracts.startOn));
  const owners = [...new Map(all.map((r) => [r.ownerId, r.owner])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = all.filter(
    (r) =>
      (!responsavel || String(r.ownerId) === responsavel) &&
      (!situacao || r.status === situacao) &&
      // Vence em até N dias: só contratos com fim, ainda não vencidos e sem renovação automática.
      (!vence || (r.endOn !== null && !r.autoRenew && daysBetween(today, r.endOn) >= 0 && daysBetween(today, r.endOn) <= Number(vence))) &&
      (!term || r.client.toLocaleLowerCase('pt-BR').includes(term)),
  );
  const active = rows.filter((r) => r.status === 'ativo');

  return (
    <>
      <PageHeader
        title="Contratos"
        actions={<span className="text-[13px] text-fg-3">{active.length} ativos{money$ ? ` · ${money(active.reduce((s, r) => s + r.monthly, 0))} por mês` : ''}</span>}
      />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-6 px-5 pt-4 pb-36 md:px-12">
        <ClientsNav current="contratos" />
        {all.length > 1 ? (
          <FilterBar
            search="Buscar cliente"
            filters={[
              ...(owners.length > 1 ? [{ name: 'responsavel', label: 'Todos os responsáveis', options: owners.map(([id, name]) => ({ value: String(id), label: name })) }] : []),
              { name: 'situacao', label: 'Qualquer situação', options: (['ativo', 'pausado', 'encerrado'] as const).map((k) => ({ value: k, label: STATUS[k].label })) },
              { name: 'vence', label: 'Qualquer vigência', options: [{ value: '30', label: 'Vence em 30 dias' }, { value: '60', label: 'Vence em 60 dias' }, { value: '90', label: 'Vence em 90 dias' }] },
            ]}
          />
        ) : null}
        {!all.length ? (
          <EmptyState icon="contrato" title="Nenhum contrato" description="O contrato nasce junto com o cliente, em Clientes > Novo cliente." />
        ) : !rows.length ? (
          <p className="px-1 text-[13px] text-fg-3">Nenhum contrato com esse responsável.</p>
        ) : (
          <div className="overflow-hidden rounded-card bg-surface shadow-surface">
            <ul className="p-2">
              {rows.map((r) => {
                const left = r.endOn ? daysBetween(today, r.endOn) : null;
                const exposed = r.status === 'ativo' && left !== null && left <= 30 && !r.autoRenew;
                return (
                  <li key={r.id}>
                    <Link href={`/clientes/${r.accountId}?aba=servicos`} className="grid gap-2 rounded-inner px-4 py-4 hover:bg-hover md:grid-cols-[minmax(0,1.4fr)_110px_minmax(0,1fr)_120px_130px] md:items-center md:gap-6">
                      <span className="min-w-0">
                        <b className="block truncate text-[14px] font-semibold">{r.client}</b>
                        <span className="block truncate text-[12.5px] text-fg-3">{r.owner} · {r.services} {r.services === 1 ? 'serviço' : 'serviços'}</span>
                      </span>
                      <span><Badge tone={STATUS[r.status].tone} dot>{STATUS[r.status].label}</Badge></span>
                      <span className="text-[13px] text-fg-2">
                        {r.endOn ? `${shortDate(r.startOn)} até ${shortDate(r.endOn)}` : `desde ${shortDate(r.startOn)}, sem data de fim`}
                        <span className={cx('block text-[12px]', exposed ? 'text-bad' : 'text-fg-4')}>{r.autoRenew ? 'renova sozinho' : left !== null && left >= 0 && r.status === 'ativo' ? `termina em ${left} ${left === 1 ? 'dia' : 'dias'}, sem renovação` : 'renovação manual'}</span>
                      </span>
                      <span className="text-[13px] text-fg-3">{r.billingDay ? `cobra dia ${r.billingDay}` : 'dia de cobrança não definido'}</span>
                      {money$ ? <span className="text-[14px] font-medium tabular-nums md:text-right">{money(r.monthly)}<span className="text-[12px] font-normal text-fg-3"> /mês</span></span> : <span />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
