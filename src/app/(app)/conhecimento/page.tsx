import { asc, desc, eq, sql } from 'drizzle-orm';
import Link from 'next/link';

import { Icon, type IconName } from '@/components/icons';
import { Badge, ButtonLink, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { environments, mentions, pages, people } from '@/db/schema';
import { relativeTime } from '@/lib/format';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Conhecimento' };

const KIND: Record<string, { label: string; icon: IconName }> = {
  documento: { label: 'Documento', icon: 'pagina' },
  processo: { label: 'Processo', icon: 'setas' },
  playbook: { label: 'Playbook', icon: 'livro' },
  ata: { label: 'Ata', icon: 'reuniao' },
  decisao: { label: 'Decisão', icon: 'alvo' },
  skill: { label: 'Skill', icon: 'console' },
  nota: { label: 'Nota', icon: 'nota' },
  diario: { label: 'Diário', icon: 'calendario' },
};

/** O segundo cérebro: páginas por ambiente, com quantas ligações cada uma tem. */
export default async function ConhecimentoPage() {
  const me = await getMe();
  const [envs, rows] = await Promise.all([
    db.select().from(environments).orderBy(asc(environments.id)),
    db
      .select({ id: pages.id, title: pages.title, kind: pages.kind, status: pages.status, env: pages.environmentId, entityType: pages.entityType, updatedAt: pages.updatedAt, owner: people.name, links: sql<number>`(select count(*) from ${mentions} m where m.source_type = 'pagina' and m.source_id = ${pages.id})::int`, backlinks: sql<number>`(select count(*) from ${mentions} m where m.target_type = 'pagina' and m.target_id = ${pages.id})::int` })
      .from(pages)
      .leftJoin(people, eq(people.id, pages.ownerId))
      .orderBy(desc(pages.updatedAt)),
  ]);
  const visibleEnvs = envs.filter((e) => e.kind !== 'pessoal' || e.ownerId === me.id);
  const groups = [
    ...visibleEnvs.map((e) => ({ key: `e${e.id}`, title: e.kind === 'pessoal' ? 'Pessoal' : e.name, list: rows.filter((r) => r.env === e.id) })),
    { key: 'clientes', title: 'Presas a clientes', list: rows.filter((r) => r.entityType === 'conta') },
  ].filter((g) => g.list.length);

  return (
    <>
      <PageHeader title="Conhecimento" actions={<ButtonLink href="/paginas/nova" capsule>Nova página</ButtonLink>} />
      <div className="mx-auto grid w-full max-w-[1104px] gap-6 px-4 pt-2 pb-32 md:px-10">
        {groups.map((g) => (
          <section key={g.key} className="grid gap-2">
            <h2 className="caps px-1">{g.title}</h2>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {g.list.map((p) => (
                <li key={p.id}>
                  <Link href={`/paginas/${p.id}`} className="grid h-full gap-2 rounded-card bg-surface p-4 shadow-surface transition-shadow hover:shadow-pop">
                    <span className="flex items-center gap-2 text-[12px] text-fg-3">
                      <Icon name={KIND[p.kind]?.icon ?? 'pagina'} className="size-4" />
                      {KIND[p.kind]?.label ?? p.kind}
                      {p.status !== 'vigente' ? <Badge tone="amber" className="ml-auto">{p.status === 'rascunho' ? 'Rascunho' : p.status}</Badge> : null}
                    </span>
                    <b className="text-[14.5px] leading-snug font-semibold">{p.title}</b>
                    <span className="mt-auto flex flex-wrap gap-x-3 text-[12px] text-fg-4">
                      <span>{relativeTime(p.updatedAt)}</span>
                      {p.links ? <span>{p.links} ligações</span> : null}
                      {p.backlinks ? <span>{p.backlinks} citações</span> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
