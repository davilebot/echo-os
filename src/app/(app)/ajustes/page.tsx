import { asc, eq, sql } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { createService } from '@/app/(app)/service-actions';
import { Icon } from '@/components/icons';
import { Badge, Button, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { ListsEditor, type EditableList } from '@/components/settings/ListsEditor';
import { priorities, projectTemplates, projects, contractItems, services, spaces, statuses, taskTypes, taxonomies, taxonomyValues, tasks, type StatusCategory } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { valueUsage } from '@/lib/list-usage';
import { groupOf } from '@/lib/lists';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Ajustes' };

const CATEGORY: Record<StatusCategory, { text: string; tone: 'gray' | 'blue' | 'amber' | 'green' | 'red' }> = {
  a_fazer: { text: 'Aberta', tone: 'gray' },
  em_andamento: { text: 'Em andamento', tone: 'blue' },
  bloqueado: { text: 'Parada', tone: 'amber' },
  concluido: { text: 'Concluída', tone: 'green' },
  cancelado: { text: 'Cancelada', tone: 'red' },
};
const TONE = { gray: 'Cinza', amber: 'Âmbar', red: 'Vermelha' } as const;

/** Serviços com suas rotinas em primeiro lugar; as listas editáveis embaixo. */
export default async function AjustesPage() {
  const me = await getMe();
  if (!canConfigure(me)) notFound();
  const [sv, sp, st, pr, tt, lists, tax, usage, taskUse] = await Promise.all([
    db
      .select({
        id: services.id,
        name: services.name,
        active: services.active,
        space: spaces.name,
        routines: sql<string[]>`coalesce((select array_agg(audience order by audience) from ${projectTemplates} r where r.service_id = ${services.id}), '{}')`,
        steps: sql<number>`(select count(*) from template_steps ts join ${projectTemplates} r on r.id = ts.template_id where r.service_id = ${services.id})::int`,
        clients: sql<number>`(select count(*) from ${projects} p join ${contractItems} i on i.id = p.contract_item_id where i.service_id = ${services.id} and p.status = 'ativo')::int`,
      })
      .from(services)
      .leftJoin(spaces, eq(spaces.id, services.spaceId))
      .orderBy(asc(services.name)),
    db.select().from(spaces).orderBy(asc(spaces.position)),
    db.select().from(statuses).orderBy(asc(statuses.position)),
    db.select().from(priorities).orderBy(asc(priorities.position)),
    db.select().from(taskTypes).orderBy(asc(taskTypes.name)),
    db.select().from(taxonomies).orderBy(asc(taxonomies.position), asc(taxonomies.name)),
    db.select().from(taxonomyValues).orderBy(asc(taxonomyValues.position), asc(taxonomyValues.id)),
    valueUsage(),
    db.execute<{ kind: string; id: number; n: number }>(sql`
      select 'status' as kind, status_id as id, count(*)::int as n from ${tasks} group by status_id
      union all select 'prioridade', priority_id, count(*)::int from ${tasks} where priority_id is not null group by priority_id
      union all select 'tipo', type_id, count(*)::int from ${tasks} group by type_id`),
  ]);
  // Cargos escritos à mão que ainda não casam com a lista: aparecem em Cargos para virar valor ou apelido.
  const looseTitles = await db.execute<{ title: string; n: number }>(sql`select title, count(*)::int as n from contacts where title_id is null and title is not null and active group by title order by n desc, title limit 30`);
  const usedBy = (kind: string) => new Map(taskUse.filter((r) => r.kind === kind).map((r) => [Number(r.id), Number(r.n)]));
  const [byStatus, byPriority, byType] = [usedBy('status'), usedBy('prioridade'), usedBy('tipo')];
  const editable: EditableList[] = [
    { key: 'status', kind: 'status', name: 'Status de tarefa', description: null, group: 'tarefas', system: true, values: st.map((s) => ({ id: s.id, label: s.name, active: true, used: byStatus.get(s.id) ?? 0, tag: CATEGORY[s.category] })) },
    { key: 'tipo_tarefa', kind: 'tipo_tarefa', name: 'Tipos de tarefa', description: null, group: 'tarefas', system: true, values: tt.map((t) => ({ id: t.id, label: t.name, active: true, used: byType.get(t.id) ?? 0, tag: t.key ? { text: 'Usado pela rotina', tone: 'lilac' as const } : undefined })) },
    { key: 'prioridade', kind: 'prioridade', name: 'Prioridades', description: null, group: 'tarefas', system: true, values: pr.map((p) => ({ id: p.id, label: p.name, active: true, used: byPriority.get(p.id) ?? 0, tag: { text: TONE[p.tone], tone: p.tone } })) },
    ...lists.map((l) => ({
      key: l.key,
      kind: 'taxonomia' as const,
      name: l.name,
      description: l.description,
      group: groupOf(l.key),
      system: l.system,
      nested: l.nested,
      fields: l.fields,
      appliesTo: l.appliesTo,
      values: tax.filter((v) => v.taxonomy === l.key).map((v) => ({ id: v.id, label: v.label, active: v.active, used: usage.get(v.id) ?? 0, description: v.description, aliases: v.aliases, parentId: v.parentId, attrs: v.attrs })),
    })),
  ];
  const catalog = Object.fromEntries(lists.map((l) => [l.key, tax.filter((v) => v.taxonomy === l.key).map((v) => ({ id: v.id, label: v.label, active: v.active }))]));
  return (
    <>
      <PageHeader title="Ajustes" />
      <div className="mx-auto grid w-full max-w-[1180px] gap-8 px-5 pt-4 pb-36 md:px-12">
        <Link href="/ajustes/equipe" className="flex items-center gap-4 rounded-card bg-surface p-5 shadow-surface transition-shadow hover:shadow-pop">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Icon name="pessoas" className="size-5" /></span>
          <span className="min-w-0 flex-1">
            <b className="block text-[15px] font-semibold">Equipe e organograma</b>
            <span className="block text-[13px] text-fg-3">Times, cargos e quem é gestor de quem. É isso que decide para quem vai a rotina do gestor.</span>
          </span>
          <Icon name="chevron" className="size-4 shrink-0 text-fg-4" />
        </Link>
        <section className="grid gap-3">
          <div className="flex items-end justify-between gap-4 px-1">
            <div>
              <h2 className="text-[15px] font-semibold">Serviços e rotinas</h2>
              <p className="text-[13px] text-fg-3">Cada serviço tem a rotina de quem executa e, se quiser, a do gestor dessa pessoa. Entrou no contrato, a rotina começa.</p>
            </div>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {sv.map((s) => (
              <li key={s.id}>
                <Link href={`/ajustes/servicos/${s.id}`} className="grid h-full gap-2 rounded-card bg-surface p-4 shadow-surface transition-shadow hover:shadow-pop">
                  <span className="flex items-center gap-2">
                    <b className="text-[14.5px] font-semibold">{s.name}</b>
                    {!s.active ? <Badge>Inativo</Badge> : null}
                    <Icon name="chevron" className="ml-auto size-4 text-fg-4" />
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {s.routines.includes('responsavel') ? <Badge tone="blue">Rotina do responsável</Badge> : <Badge tone="amber">Sem rotina</Badge>}
                    {s.routines.includes('gestor') ? <Badge tone="lilac">Rotina do gestor</Badge> : null}
                  </span>
                  <span className="text-[12px] text-fg-3">{s.steps} passos · {s.clients} {s.clients === 1 ? 'cliente ativo' : 'clientes ativos'}{s.space ? ` · espaço ${s.space}` : ''}</span>
                </Link>
              </li>
            ))}
          </ul>
          <form action={createService} className="flex flex-wrap items-end gap-2 rounded-card bg-surface p-4 shadow-surface">
            <label className="grid min-w-48 flex-1 gap-1 text-[12px] text-fg-3">
              Novo serviço
              <input name="name" required placeholder="Ex.: Consultoria de vendas" className="h-9 rounded-ctl bg-sunken px-3 text-[13px] text-fg outline-none ring-1 ring-line ring-inset" />
            </label>
            <label className="grid w-36 gap-1 text-[12px] text-fg-3">
              Nome curto
              <input name="shortName" placeholder="Consultoria" className="h-9 rounded-ctl bg-sunken px-3 text-[13px] text-fg outline-none ring-1 ring-line ring-inset" />
            </label>
            <label className="grid w-40 gap-1 text-[12px] text-fg-3">
              Espaço
              <select name="spaceId" className="h-9 rounded-ctl bg-sunken px-2 text-[13px] text-fg ring-1 ring-line ring-inset">
                {sp.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
            <Button type="submit">Criar e montar a rotina</Button>
          </form>
        </section>

        <section id="listas" className="grid scroll-mt-20 gap-3">
          <div className="px-1">
            <h2 className="text-[15px] font-semibold">Listas</h2>
            <p className="text-[13px] text-fg-3">As opções que aparecem nos formulários. Clique num valor para renomear, arraste para reordenar. Pelo menu de cada valor dá para pôr apelidos, ligar a outros valores e mesclar duplicados. Valor em uso não se apaga: desative e ele some dos formulários sem sumir dos registros antigos.</p>
          </div>
          <ListsEditor lists={editable} catalog={catalog} looseTitles={looseTitles.map((r) => ({ title: r.title, n: Number(r.n) }))} />
        </section>
      </div>
    </>
  );
}
