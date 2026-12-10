import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import Link from 'next/link';

import { FilterBar } from '@/components/FilterBar';
import { EmptyState, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { accounts, organizations, people, projects, spaces } from '@/db/schema';
import { visibleProjectIds } from '@/lib/access';
import { shortDate, todayISO } from '@/lib/format';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Projetos' };

/**
 * Projetos: cada serviço contratado por um cliente é um projeto, agrupado pelo
 * serviço. Os internos (o que não é de cliente) ficam num bloco à parte.
 */
export default async function ProjetosPage({ searchParams }: { searchParams: Promise<{ responsavel?: string; cliente?: string }> }) {
  const me = await getMe();
  const { responsavel, cliente } = await searchParams;
  const visible = await visibleProjectIds(me);
  const scope = visible === 'all' ? undefined : inArray(projects.id, visible.length ? visible : [0]);
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      accountId: projects.accountId,
      client: organizations.tradeName,
      area: spaces.name,
      areaPos: spaces.position,
      ownerId: projects.ownerId,
      owner: people.name,
      open: sql<number>`(select count(*) from tasks t join statuses s on s.id = t.status_id where t.project_id = ${projects.id} and s.category not in ('concluido','cancelado'))::int`,
      next: sql<string | null>`(select min(t.due_on)::text from tasks t join statuses s on s.id = t.status_id where t.project_id = ${projects.id} and s.category not in ('concluido','cancelado') and not exists (select 1 from task_blocks b where b.task_id = t.id and b.resolved_at is null))`,
      blocked: sql<number>`(select count(*) from task_blocks b join tasks t on t.id = b.task_id where t.project_id = ${projects.id} and b.resolved_at is null)::int`,
    })
    .from(projects)
    .innerJoin(spaces, eq(spaces.id, projects.spaceId))
    .leftJoin(accounts, eq(accounts.id, projects.accountId))
    .leftJoin(organizations, eq(organizations.id, accounts.organizationId))
    .leftJoin(people, eq(people.id, projects.ownerId))
    .where(and(scope, eq(projects.status, 'ativo')))
    .orderBy(asc(spaces.position), asc(organizations.tradeName), asc(projects.name));

  const owners = [...new Map(rows.filter((r) => r.ownerId).map((r) => [r.ownerId!, r.owner!])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const clients = [...new Map(rows.filter((r) => r.accountId).map((r) => [r.accountId!, r.client ?? r.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = rows.filter((r) => (!responsavel || String(r.ownerId) === responsavel) && (!cliente || String(r.accountId) === cliente));
  const clientRows = shown.filter((r) => r.accountId);
  const internal = shown.filter((r) => !r.accountId);
  const areas = [...new Set(clientRows.map((r) => r.area))];

  return (
    <>
      <PageHeader eyebrow="Projetos" title="Serviços em andamento" />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-12 px-5 pt-4 pb-36 md:px-12">
        {!rows.length ? <EmptyState icon="espaco" title="Nenhum projeto ainda" description="Quando um serviço entra no contrato de um cliente, o projeto aparece aqui com quem cuida e o que vem a seguir." /> : null}
        {rows.length > 1 ? (
          <FilterBar
            className="-mb-6"
            filters={[
              ...(owners.length > 1 ? [{ name: 'responsavel', label: 'Todos os responsáveis', options: owners.map(([id, name]) => ({ value: String(id), label: name })) }] : []),
              ...(clients.length > 1 ? [{ name: 'cliente', label: 'Todos os clientes', options: clients.map(([id, name]) => ({ value: String(id), label: name })) }] : []),
            ]}
          />
        ) : null}
        {rows.length && !shown.length ? <p className="px-1 text-[13px] text-fg-3">Nenhum projeto com esses filtros.</p> : null}
        {areas.map((area) => (
          <section key={area} className="grid gap-4">
            <h2 className="px-1 font-display text-[19px] font-semibold tracking-[-0.02em]">{area}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {clientRows.filter((r) => r.area === area).map((r) => <ProjectCard key={r.id} row={r} title={r.client ?? r.name} service={r.name.startsWith(`${area} · `) ? null : r.name.split(' · ')[0]} />)}
            </div>
          </section>
        ))}
        {internal.length ? (
          <section className="grid gap-4">
            <div className="px-1">
              <h2 className="font-display text-[19px] font-semibold tracking-[-0.02em]">Internos</h2>
              <p className="mt-1 text-[13px] text-fg-3">Trabalho da Echo que não é de nenhum cliente.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {internal.map((r) => <ProjectCard key={r.id} row={r} title={r.name} />)}
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}

function ProjectCard({ row, title, service = null }: { row: { id: number; owner: string | null; open: number; next: string | null; blocked: number }; title: string; service?: string | null }) {
  return (
    <Link href={`/projetos/${row.id}`} className="grid gap-5 rounded-card bg-surface p-6 shadow-surface transition-shadow hover:shadow-pop">
      <div className="min-w-0">
        <p className="truncate text-[16px] font-semibold tracking-[-0.01em]">{title}</p>
        <p className="mt-1 truncate text-[13px] text-fg-3">{[service, row.owner ? `Com ${row.owner}` : 'Sem responsável'].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="flex items-end justify-between gap-4 text-[13px]">
        <span><b className="font-display text-[22px] font-semibold tabular-nums">{row.open}</b> <span className="text-fg-3">{row.open === 1 ? 'aberta' : 'abertas'}</span></span>
        {row.blocked ? <span className="text-lilac">{row.blocked === 1 ? '1 bloqueada' : `${row.blocked} bloqueadas`}</span> : null}
        {row.next ? row.next < todayISO() ? <span className="text-bad">atrasado desde {shortDate(row.next)}</span> : <span className="text-fg-3">próximo prazo {shortDate(row.next)}</span> : null}
      </div>
    </Link>
  );
}
