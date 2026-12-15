import Link from 'next/link';

import { FilterBar } from '@/components/FilterBar';
import { Badge, EmptyState, PageHeader } from '@/components/ui';
import { canSeeMoney } from '@/lib/access';
import { HEALTH_LABEL, STATUS_LABEL, listAccounts } from '@/lib/accounts';
import { money, shortDate } from '@/lib/format';
import { getMe } from '@/lib/session';
import { and, asc, eq, sql } from 'drizzle-orm';
import { NewClientButton } from '@/components/clients/ClientForms';
import { HandoffInbox } from '@/components/clients/Handoffs';
import { billingIssues, pendingHandoffs } from '@/lib/handoff';
import { ClientsNav } from '@/components/clients/ClientsNav';
import { db } from '@/db';
import { people, services, taxonomyValues } from '@/db/schema';
import { HEALTH_TONE, STATUS_TONE } from '@/lib/tones';

export const metadata = { title: 'Clientes' };

/** Base de clientes: cada coluna é um campo calculado ou da base, nunca texto solto. */
export default async function ClientesPage({ searchParams }: { searchParams: Promise<{ responsavel?: string; saude?: string; situacao?: string; servico?: string; q?: string }> }) {
  const me = await getMe();
  const { responsavel, saude, situacao, servico, q } = await searchParams;
  const term = q?.trim().toLocaleLowerCase('pt-BR');
  const all = await listAccounts(me);
  const owners = [...new Map(all.map((a) => [a.ownerId, a.owner])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const serviceNames = [...new Set(all.flatMap((a) => a.services.map((s) => s.name)))].sort();
  const accounts = all.filter(
    (a) =>
      (!responsavel || String(a.ownerId) === responsavel) &&
      (!saude || a.health === saude) &&
      (!situacao || a.status === situacao) &&
      (!servico || a.services.some((s) => s.name === servico)) &&
      (!term || `${a.name} ${a.segment ?? ''} ${a.city ?? ''}`.toLocaleLowerCase('pt-BR').includes(term)),
  );
  const money$ = canSeeMoney(me);
  const [team, segments, catalog] = me.role === 'diretoria'
    ? await Promise.all([
        db.select({ id: people.id, name: people.name }).from(people).where(and(eq(people.active, true), eq(people.kind, 'humano'))).orderBy(asc(people.name)),
        db.select({ id: taxonomyValues.id, name: taxonomyValues.label }).from(taxonomyValues).where(and(eq(taxonomyValues.taxonomy, 'segmento'), eq(taxonomyValues.active, true))).orderBy(asc(taxonomyValues.position)),
        db.select({ id: services.id, name: services.name, billing: services.billingDefault, routines: sql<number>`(select count(*) from project_templates r where r.service_id = "services"."id")::int` }).from(services).where(eq(services.active, true)).orderBy(asc(services.name)),
      ])
    : [[], [], []];
  // Contratos assinados no Autentique esperando a diretoria (chegam pelo webhook).
  const [handoffList, issues] = me.role === 'diretoria' ? await Promise.all([pendingHandoffs(), billingIssues()]) : [[], []];
  const showInbox = me.role === 'diretoria' && (Boolean(process.env.AUTENTIQUE_WEBHOOK_SEGREDO) || handoffList.length > 0 || issues.length > 0);
  return (
    <>
      <PageHeader
        title="Clientes"
        actions={
          <>
            <span className="text-[13px] text-fg-3">{accounts.length} na carteira{money$ ? ` · ${money(accounts.reduce((s, a) => s + a.mrrCents, 0))} por mês` : ''}</span>
            {me.role === 'diretoria' ? <NewClientButton people={team} segments={segments} meId={me.id} services={catalog} /> : null}
          </>
        }
      />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-6 px-5 pt-4 pb-36 md:px-12">
        <ClientsNav current="clientes" />
        {showInbox ? <HandoffInbox canSearch={Boolean(process.env.AUTENTIQUE_TOKEN)} items={handoffList} issues={issues} people={team} segments={segments} meId={me.id} services={catalog} /> : null}
        {all.length > 1 ? (
          <FilterBar
            search="Buscar cliente"
            filters={[
              ...(owners.length > 1 ? [{ name: 'responsavel', label: 'Todos os responsáveis', options: owners.map(([id, name]) => ({ value: String(id), label: name })) }] : []),
              { name: 'saude', label: 'Qualquer saúde', options: Object.entries(HEALTH_LABEL).map(([value, label]) => ({ value, label })) },
              { name: 'situacao', label: 'Qualquer situação', options: Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })) },
              ...(serviceNames.length > 1 ? [{ name: 'servico', label: 'Todos os serviços', options: serviceNames.map((n) => ({ value: n, label: n })) }] : []),
            ]}
          />
        ) : null}
        {!all.length ? (
          <EmptyState icon="empresa" title="Nenhum cliente visível" description="Você vê os clientes que são seus ou que foram compartilhados com você." />
        ) : !accounts.length ? (
          <p className="px-1 text-[13px] text-fg-3">Nenhum cliente com esses filtros.</p>
        ) : (
          <div className="overflow-x-auto rounded-card bg-surface shadow-surface">
            <table className="w-full min-w-[860px] text-[13px]">
              <thead className="text-left text-[12px] text-fg-3">
                <tr className="border-b border-line-soft">
                  <th className="px-5 py-2.5 font-medium">Cliente</th>
                  <th className="px-3 py-2.5 font-medium">Situação</th>
                  <th className="px-3 py-2.5 font-medium">Saúde</th>
                  <th className="px-3 py-2.5 font-medium">Serviços</th>
                  <th className="px-3 py-2.5 font-medium">Responsável</th>
                  {money$ ? <th className="px-3 py-2.5 text-right font-medium">Mensal</th> : null}
                  <th className="px-3 py-2.5 text-right font-medium">Tarefas</th>
                  <th className="px-3 py-2.5 font-medium">Contrato até</th>
                  <th className="px-5 py-2.5 font-medium">Último contato</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} className="group border-b border-line-soft last:border-0 hover:bg-hover">
                    <td className="px-5 py-3">
                      <Link href={`/clientes/${a.id}`} className="grid">
                        <b className="font-semibold whitespace-nowrap group-hover:underline">{a.name}</b>
                        <span className="text-[12px] text-fg-3">{[a.segment, a.city].filter(Boolean).join(' · ')}</span>
                      </Link>
                    </td>
                    <td className="px-3 py-3"><Badge tone={STATUS_TONE[a.status]} dot>{STATUS_LABEL[a.status]}</Badge></td>
                    <td className="px-3 py-3" title={a.causes.map((c) => c.label).join('\n')}><Badge tone={HEALTH_TONE[a.health]}>{HEALTH_LABEL[a.health]}</Badge></td>
                    <td className="px-3 py-3">{a.services.map((s) => s.name).join(', ')}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{a.owner}</td>
                    {money$ ? <td className="px-3 py-3 text-right tabular-nums">{money(a.mrrCents)}</td> : null}
                    <td className="px-3 py-3 text-right tabular-nums">{a.openTasks}{a.lateTasks ? <span className="text-bad"> · {a.lateTasks} {a.lateTasks === 1 ? 'atrasada' : 'atrasadas'}</span> : null}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">{shortDate(a.nextContractEnd)}</td>
                    <td className="px-5 py-3 whitespace-nowrap text-fg-2">{a.lastContactDays === null ? 'Nunca' : a.lastContactDays === 0 ? 'Hoje' : `Há ${a.lastContactDays} ${a.lastContactDays === 1 ? 'dia' : 'dias'}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
