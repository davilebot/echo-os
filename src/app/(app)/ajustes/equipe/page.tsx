import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { Badge, Card, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { departments, memberships, people, permissions, roles } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { getMe } from '@/lib/session';

import type { Reach } from '@/lib/reach';

import { InactivePeople, NewPersonButton, PeopleTable, ReachSelect, Teams, type PersonRow } from './Equipe';

export const metadata = { title: 'Equipe e organograma' };

const PERMS: Array<[string, string, string, string]> = [
  ['Valores e mensalidade', 'Vê', 'Vê', 'Não vê'],
  ['Cadastrar cliente', 'Sim', 'Não', 'Não'],
  ['Contrato e serviços', 'Edita todos', 'Edita os que é dono', 'Só vê'],
  ['Métricas', 'Tudo, com dinheiro', 'Dos seus clientes, com dinheiro', 'Dos seus clientes, sem dinheiro'],
  ['Financeiro', 'Sim', 'Não', 'Não'],
  ['Ajustes, equipe e acessos', 'Sim', 'Não', 'Não'],
];

const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/**
 * Organograma: quem é de qual time e quem é gestor de quem. O gestor é quem
 * recebe a rotina do gestor nos serviços que a pessoa cuida.
 */
export default async function EquipePage() {
  const me = await getMe();
  if (!canConfigure(me)) notFound();
  const [rows, teams, roleList] = await Promise.all([
    db
      .select({
        id: people.id,
        name: people.name,
        email: people.email,
        active: people.active,
        pending: sql<boolean>`${people.passwordHash} is null`,
        lastLoginAt: people.lastLoginAt,
        roleId: people.roleId,
        role: roles.name,
        departmentId: memberships.departmentId,
        team: departments.name,
        title: memberships.title,
        supervisorId: memberships.supervisorId,
        services: sql<number>`(select count(*) from projects p where p.owner_id = ${people.id} and p.contract_item_id is not null and p.status = 'ativo')::int`,
      })
      .from(people)
      .innerJoin(roles, eq(roles.id, people.roleId))
      .leftJoin(memberships, and(eq(memberships.personId, people.id), isNull(memberships.endOn)))
      .leftJoin(departments, eq(departments.id, memberships.departmentId))
      .where(eq(people.kind, 'humano'))
      .orderBy(asc(people.name)),
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select({ id: roles.id, key: roles.key, name: roles.name, reach: sql<Reach | null>`(select p.scope from ${permissions} p where p.role_id = "roles"."id" and p.resource = 'conta' and p.action = 'ver' limit 1)`, edit: sql<Reach | null>`(select p.scope from ${permissions} p where p.role_id = "roles"."id" and p.resource = 'conta' and p.action = 'editar' limit 1)` }).from(roles).orderBy(asc(roles.id)),
  ]);
  const everyone: PersonRow[] = rows.map((r) => ({ ...r, lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null }));
  const list = everyone.filter((p) => p.active);
  const inactive = everyone.filter((p) => !p.active);
  const ids = new Set(list.map((p) => p.id));
  const kids = (id: number | null) => list.filter((p) => (id === null ? !p.supervisorId || !ids.has(p.supervisorId) : p.supervisorId === id));

  function Node({ p, depth }: { p: PersonRow; depth: number }) {
    const below = depth < 12 ? kids(p.id) : [];
    return (
      <li>
        <div className="grid w-[200px] justify-items-center gap-1.5 rounded-card bg-surface px-4 py-4 text-center shadow-surface">
          <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">{initials(p.name)}</span>
          <b className="text-[14px] leading-tight font-semibold">{p.name}</b>
          <span className="text-[12px] leading-snug text-fg-3">{p.title ?? 'Sem cargo'}</span>
          <span className="flex flex-wrap justify-center gap-1">
            <Badge tone={p.team ? 'blue' : 'amber'}>{p.team ?? 'Sem time'}</Badge>
            {p.services ? <Badge>{p.services} {p.services === 1 ? 'serviço' : 'serviços'}</Badge> : null}
          </span>
        </div>
        {below.length ? <ul>{below.map((c) => <Node key={c.id} p={c} depth={depth + 1} />)}</ul> : null}
      </li>
    );
  }

  return (
    <>
      <PageHeader eyebrow={<Link href="/ajustes" className="hover:underline">Ajustes</Link>} title="Equipe e organograma" />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-10 px-5 pt-4 pb-36 md:px-12">
        <p className="max-w-[720px] px-1 text-[14px] leading-relaxed text-fg-2">
          Aqui você define o time de cada pessoa e quem é gestor de quem. Isso decide para quem vão as rotinas: a rotina do responsável vai para quem cuida do serviço, e a rotina do gestor vai para o gestor dessa pessoa. Trocou o gestor, as tarefas abertas do gestor passam junto.
        </p>

        <section className="grid gap-4">
          <h2 className="px-1 font-display text-[19px] font-semibold tracking-[-0.02em]">Organograma</h2>
          <Card padded={false}>
            <div className="canvas-dots overflow-x-auto rounded-card px-6 py-10">
              <div className="org-tree mx-auto w-max min-w-full">
                <ul>{kids(null).map((p) => <Node key={p.id} p={p} depth={0} />)}</ul>
              </div>
            </div>
          </Card>
        </section>

        <section className="grid gap-4">
          <div className="flex flex-wrap items-end justify-between gap-4 px-1">
            <div>
              <h2 className="font-display text-[19px] font-semibold tracking-[-0.02em]">Pessoas e acessos</h2>
              <p className="mt-1 text-[13px] text-fg-3">Quem entra no sistema. O papel define o que a pessoa enxerga; time, cargo e gestor montam o organograma.</p>
            </div>
            <NewPersonButton teams={teams.map((t) => ({ id: t.id, name: t.name }))} roles={roleList} people={list.map((p) => ({ id: p.id, name: p.name }))} />
          </div>
          <PeopleTable people={list} teams={teams.map((t) => ({ id: t.id, name: t.name }))} roles={roleList} meId={me.id} />
          {inactive.length ? <InactivePeople people={inactive} /> : null}
        </section>

        <section className="grid gap-4">
          <h2 className="px-1 font-display text-[19px] font-semibold tracking-[-0.02em]">O que cada papel pode</h2>
          <Card padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13.5px]">
                <thead>
                  <tr className="text-left text-[11.5px] tracking-[0.08em] text-fg-3 uppercase">
                    <th className="px-6 py-4 font-medium"> </th>
                    <th className="px-4 py-4 font-medium">Diretoria</th>
                    <th className="px-4 py-4 font-medium">Gestor de carteira</th>
                    <th className="px-6 py-4 font-medium">Comercial</th>
                  </tr>
                </thead>
                <tbody className="[&_td]:border-t [&_td]:border-line-soft [&_td]:px-4 [&_td]:py-3.5 [&_td:first-child]:px-6 [&_td:first-child]:font-medium [&_td:last-child]:px-6">
                  <tr>
                    <td>Clientes, projetos e tarefas</td>
                    <td>Todos</td>
                    {(['gestor', 'comercial'] as const).map((key) => {
                      const role = roleList.find((r) => r.key === key);
                      return <td key={key}>{role ? <ReachSelect roleId={role.id} value={role.reach ?? 'proprio'} label={role.name} /> : null}</td>;
                    })}
                  </tr>
                  <tr>
                    <td>Editar clientes (empresa, contatos, listas)</td>
                    <td>Todos</td>
                    {(['gestor', 'comercial'] as const).map((key) => {
                      const role = roleList.find((r) => r.key === key);
                      return <td key={key}>{role ? <ReachSelect roleId={role.id} value={role.edit ?? 'proprio'} label={role.name} action="editar" /> : null}</td>;
                    })}
                  </tr>
                  {PERMS.map(([what, dir, ges, com]) => (
                    <tr key={what}><td>{what}</td><td>{dir}</td><td className="text-fg-2">{ges}</td><td className="text-fg-2">{com}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <p className="px-1 text-[12.5px] text-fg-3">“Os seus clientes” são os que a pessoa é dona, os em que cuida de um serviço ou tem tarefa, e os que recebeu por acesso pontual. “Os da equipe” somam os de quem se reporta a ela no organograma; “os do time inteiro”, os de todos do mesmo time. Editar vale para os clientes em que alguém nesse alcance é dono ou cuida de um serviço; ter só uma tarefa no cliente não dá direito de editar. Tudo é conferido no servidor a cada clique, então mudar o papel ou desativar vale na hora.</p>
        </section>

        <section className="grid gap-4">
          <h2 className="px-1 font-display text-[19px] font-semibold tracking-[-0.02em]">Times</h2>
          <Teams teams={teams.map((t) => ({ id: t.id, name: t.name, leadId: t.leadId, members: list.filter((p) => p.departmentId === t.id).map((p) => p.name) }))} people={list.map((p) => ({ id: p.id, name: p.name }))} />
        </section>
      </div>
    </>
  );
}
