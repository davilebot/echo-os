import { asc, eq, sql } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { createService } from '@/app/(app)/service-actions';
import { Icon } from '@/components/icons';
import { Badge, Button, Card, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { priorities, projectTemplates, projects, contractItems, services, spaces, statuses, taskTypes, taxonomyValues } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Ajustes' };

const TAXONOMY: Record<string, string> = { segmento: 'Segmentos', regiao: 'Regiões', porte: 'Portes', cargo: 'Cargos', area: 'Áreas', senioridade: 'Senioridades', motivo_saude: 'Motivos de saúde', tipo_interacao: 'Tipos de interação', motivo_bloqueio: 'Motivos de bloqueio', origem_conta: 'Origens de cliente', motivo_rejeicao: 'Motivos de rejeição' };

/** Serviços com suas rotinas em primeiro lugar; as listas fechadas embaixo. */
export default async function AjustesPage() {
  const me = await getMe();
  if (!canConfigure(me)) notFound();
  const [sv, sp, st, pr, tt, tax] = await Promise.all([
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
    db.select().from(taskTypes),
    db.select().from(taxonomyValues).orderBy(asc(taxonomyValues.taxonomy), asc(taxonomyValues.position)),
  ]);
  const chips = (list: string[]) => <div className="flex flex-wrap gap-1.5">{list.map((l) => <Badge key={l}>{l}</Badge>)}</div>;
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

        <section className="grid gap-3 md:grid-cols-2">
          <h2 className="px-1 text-[15px] font-semibold md:col-span-2">Listas fechadas</h2>
          <Card title="Status de tarefa">{chips(st.map((s) => s.name))}</Card>
          <Card title="Tipos de tarefa">{chips(tt.map((t) => t.name))}</Card>
          <Card title="Prioridades">{chips(pr.map((p) => p.name))}</Card>
          {Object.entries(TAXONOMY).map(([key, label]) => {
            const list = tax.filter((t) => t.taxonomy === key);
            return list.length ? <Card key={key} title={label}>{chips(list.map((t) => t.label))}</Card> : null;
          })}
        </section>
      </div>
    </>
  );
}
