import { asc } from 'drizzle-orm';
import { notFound } from 'next/navigation';

import { Badge, Card, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { deliveryTypes, priorities, services, statuses, taskTypes, taxonomyValues } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Ajustes' };

const TAXONOMY: Record<string, string> = { segmento: 'Segmentos', regiao: 'Regiões', porte: 'Portes', cargo: 'Cargos', area: 'Áreas', senioridade: 'Senioridades', motivo_saude: 'Motivos de saúde', tipo_interacao: 'Tipos de interação', motivo_bloqueio: 'Motivos de bloqueio', origem_conta: 'Origens de cliente', tema_treinamento: 'Temas de treinamento', motivo_encerramento: 'Motivos de encerramento', motivo_rejeicao: 'Motivos de rejeição' };

/** Listas que a diretoria mantém: tudo o que vira escolha fechada nas telas. */
export default async function AjustesPage() {
  const me = await getMe();
  if (!canConfigure(me)) notFound();
  const [st, pr, tt, sv, dt, tax] = await Promise.all([
    db.select().from(statuses).orderBy(asc(statuses.position)),
    db.select().from(priorities).orderBy(asc(priorities.position)),
    db.select().from(taskTypes),
    db.select().from(services),
    db.select().from(deliveryTypes),
    db.select().from(taxonomyValues).orderBy(asc(taxonomyValues.taxonomy), asc(taxonomyValues.position)),
  ]);
  const chips = (list: string[]) => <div className="flex flex-wrap gap-1.5">{list.map((l) => <Badge key={l}>{l}</Badge>)}</div>;
  return (
    <>
      <PageHeader title="Ajustes" />
      <div className="mx-auto grid w-full max-w-[1104px] gap-4 px-4 pt-2 pb-32 md:grid-cols-2 md:px-10">
        <Card title="Status de tarefa">{chips(st.map((s) => s.name))}</Card>
        <Card title="Prioridades">{chips(pr.map((p) => p.name))}</Card>
        <Card title="Tipos de tarefa">{chips(tt.map((t) => t.name))}</Card>
        <Card title="Serviços">{chips(sv.map((s) => s.name))}</Card>
        <Card title="Tipos de entrega">{chips(dt.map((d) => d.name))}</Card>
        {Object.entries(TAXONOMY).map(([key, label]) => {
          const list = tax.filter((t) => t.taxonomy === key);
          return list.length ? <Card key={key} title={label}>{chips(list.map((t) => t.label))}</Card> : null;
        })}
      </div>
    </>
  );
}
