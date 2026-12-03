import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { savePage } from '@/app/(app)/task-actions';
import { BlockEditor } from '@/components/editor/BlockEditor';
import { db } from '@/db';
import { accounts, environments, mentions, organizations, pages, people, tasks } from '@/db/schema';
import { canSeePage } from '@/lib/access';
import { areaName, type Area } from '@/lib/knowledge';
import { relativeTime } from '@/lib/format';
import { getMe } from '@/lib/session';
import { PageMenu, PageProperties } from './PageProperties';
import { TitleInput } from './TitleInput';

export default async function PaginaPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const me = await getMe();
  const [row] = await db.select({ page: pages, env: environments, owner: people.name }).from(pages).leftJoin(environments, eq(environments.id, pages.environmentId)).leftJoin(people, eq(people.id, pages.ownerId)).where(eq(pages.id, id));
  if (!row) notFound();
  const { page } = row;
  if (!(await canSeePage(me, page.id))) notFound();

  const [back, out] = await Promise.all([
    db.select({ type: mentions.sourceType, id: mentions.sourceId }).from(mentions).where(and(eq(mentions.targetType, 'pagina'), eq(mentions.targetId, id))),
    db.select({ type: mentions.targetType, id: mentions.targetId }).from(mentions).where(and(eq(mentions.sourceType, 'pagina'), eq(mentions.sourceId, id))),
  ]);
  const ids = (list: typeof back, type: string) => list.filter((m) => m.type === type).map((m) => m.id);
  const [backPages, backTasks, outAccounts] = await Promise.all([
    ids(back, 'pagina').length ? db.select({ id: pages.id, label: pages.title }).from(pages).where(inArray(pages.id, ids(back, 'pagina'))) : [],
    ids(back, 'tarefa').length ? db.select({ id: tasks.id, label: tasks.title }).from(tasks).where(inArray(tasks.id, ids(back, 'tarefa'))) : [],
    ids(out, 'conta').length ? db.select({ id: accounts.id, label: organizations.tradeName }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(inArray(accounts.id, ids(out, 'conta'))) : [],
  ]);
  const areaRows = await db
    .select()
    .from(environments)
    .where(or(sql`${environments.kind} <> 'pessoal'`, eq(environments.ownerId, me.id)))
    .orderBy(asc(environments.position), asc(environments.id));
  const areas: Area[] = areaRows.map((e) => ({ id: e.id, name: areaName(e), kind: e.kind, mine: e.kind === 'pessoal' }));
  const [client] = page.entityType === 'conta' && page.entityId ? await db.select({ id: accounts.id, name: organizations.tradeName }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(eq(accounts.id, page.entityId)) : [];

  return (
    <div className="mx-auto grid w-full max-w-[760px] gap-6 px-5 pt-10 pb-36 md:px-12">
      <div className="flex items-center gap-3">
        <nav aria-label="Trilha" className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-fg-3">
          {client ? (
            <Link href={`/clientes/${client.id}`} className="hover:text-fg">
              {client.name}
            </Link>
          ) : (
            <>
              <Link href="/conhecimento" className="hover:text-fg">
                Conhecimento
              </Link>
              {row.env ? (
                <>
                  <span aria-hidden>/</span>
                  <Link href={`/conhecimento?area=${row.env.id}`} className="truncate hover:text-fg">
                    {areaName(row.env)}
                  </Link>
                </>
              ) : null}
            </>
          )}
        </nav>
        <PageMenu page={{ id: page.id, title: page.title, archived: Boolean(page.archivedAt) }} />
      </div>
      <div className="grid gap-4">
        <TitleInput id={page.id} title={page.title} />
        <PageProperties
          page={{ id: page.id, title: page.title, kind: page.kind, status: page.status, areaId: page.environmentId, archived: Boolean(page.archivedAt) }}
          areas={areas}
          owner={row.owner}
          edited={relativeTime(page.updatedAt)}
          clientBound={Boolean(client)}
        />
      </div>
      <BlockEditor initial={page.content} onSave={savePage.bind(null, page.id)} className="min-h-[40vh] text-[15px]" />
      {backPages.length || backTasks.length || outAccounts.length ? (
        <section className="grid gap-3 border-t border-line-soft pt-5">
          {outAccounts.length ? (
            <div>
              <h2 className="mb-1.5 text-[12px] font-medium text-fg-3">Esta página liga a</h2>
              <div className="flex flex-wrap gap-1.5">{outAccounts.map((a) => <Link key={a.id} href={`/clientes/${a.id}`} className="mention">@{a.label}</Link>)}</div>
            </div>
          ) : null}
          {backPages.length || backTasks.length ? (
            <div>
              <h2 className="mb-1.5 text-[12px] font-medium text-fg-3">Mencionada em</h2>
              <div className="flex flex-wrap gap-1.5">
                {backPages.map((p) => <Link key={`p${p.id}`} href={`/paginas/${p.id}`} className="mention">{p.label}</Link>)}
                {backTasks.map((t) => <Link key={`t${t.id}`} href={`/paginas/${id}?tarefa=${t.id}`} scroll={false} className="mention">{t.label}</Link>)}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
