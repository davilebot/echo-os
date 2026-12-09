import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import Link from 'next/link';
import { Fragment } from 'react';
import { notFound } from 'next/navigation';

import { savePage } from '@/app/(app)/task-actions';
import { BlockEditor } from '@/components/editor/BlockEditor';
import { db } from '@/db';
import { accounts, environments, mentions, organizations, pageVersions, pages, people, skillFiles, tasks } from '@/db/schema';
import { canSeePage } from '@/lib/access';
import { KnowledgeTree } from '@/app/(app)/conhecimento/KnowledgeTree';
import { loadKnowledge } from '@/app/(app)/conhecimento/load';
import { Icon } from '@/components/icons';
import { areaName, kindIcon } from '@/lib/knowledge';
import { relativeTime } from '@/lib/format';
import { getMe } from '@/lib/session';
import { BackButton, NewSubpageButton, PageActions, RestoreButton } from './PageActions';
import { PageMenu, PageProperties } from './PageProperties';
import { TitleInput } from './TitleInput';

export default async function PaginaPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const me = await getMe();
  const [row] = await db.select({ page: pages, env: environments, owner: people.name }).from(pages).leftJoin(environments, eq(environments.id, pages.environmentId)).leftJoin(people, eq(people.id, pages.ownerId)).where(eq(pages.id, id));
  if (!row) notFound();
  const { page } = row;
  if (!(await canSeePage(me, page.id))) notFound();

  const [back, out, versions, files] = await Promise.all([
    db.select({ type: mentions.sourceType, id: mentions.sourceId }).from(mentions).where(and(eq(mentions.targetType, 'pagina'), eq(mentions.targetId, id))),
    db.select({ type: mentions.targetType, id: mentions.targetId }).from(mentions).where(and(eq(mentions.sourceType, 'pagina'), eq(mentions.sourceId, id))),
    db.select({ id: pageVersions.id, number: pageVersions.number, at: pageVersions.createdAt, author: people.name }).from(pageVersions).leftJoin(people, eq(people.id, pageVersions.authorId)).where(eq(pageVersions.pageId, id)).orderBy(desc(pageVersions.number)),
    page.kind === 'skill' ? db.select({ path: skillFiles.path, size: skillFiles.size }).from(skillFiles).where(eq(skillFiles.pageId, id)).orderBy(asc(skillFiles.path)) : [],
  ]);
  const ids = (list: typeof back, type: string) => list.filter((m) => m.type === type).map((m) => m.id);
  const [backPages, backTasks, outAccounts] = await Promise.all([
    ids(back, 'pagina').length ? db.select({ id: pages.id, label: pages.title }).from(pages).where(inArray(pages.id, ids(back, 'pagina'))) : [],
    ids(back, 'tarefa').length ? db.select({ id: tasks.id, label: tasks.title }).from(tasks).where(inArray(tasks.id, ids(back, 'tarefa'))) : [],
    ids(out, 'conta').length ? db.select({ id: accounts.id, label: organizations.tradeName }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(inArray(accounts.id, ids(out, 'conta'))) : [],
  ]);
  const { areas, rows } = await loadKnowledge(me);
  const ancestors: typeof rows = [];
  for (let r = rows.find((x) => x.id === page.parentId); r && !ancestors.includes(r); r = rows.find((x) => x.id === r!.parentId)) ancestors.unshift(r);
  const children = rows.filter((r) => r.parentId === id && !r.archived).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const [client] = page.entityType === 'conta' && page.entityId ? await db.select({ id: accounts.id, name: organizations.tradeName }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(eq(accounts.id, page.entityId)) : [];

  const pageInfo = { id: page.id, title: page.title, areaId: page.environmentId, parentId: page.parentId, archived: Boolean(page.archivedAt) };
  const area = areas.find((a) => a.id === page.environmentId);
  const backHref = client ? `/clientes/${client.id}` : ancestors.length ? `/paginas/${ancestors[ancestors.length - 1].id}` : area ? `/conhecimento?area=${area.id}` : '/conhecimento';

  return (
    <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-8 px-5 pt-6 pb-36 md:grid-cols-[220px_minmax(0,1fr)] md:px-12">
      <KnowledgeTree key={id} areas={areas} rows={rows} active={{ pageId: id }} />
      <div className="mx-auto grid w-full max-w-[760px] content-start gap-6">
      <div className="flex items-center gap-2">
        <BackButton fallback={backHref} />
        <nav aria-label="Trilha" className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-fg-3">
          {client ? (
            <Link href={`/clientes/${client.id}`} className="hover:text-fg">
              {client.name}
            </Link>
          ) : (
            <>
              <Link href="/conhecimento" className="hidden hover:text-fg sm:inline">
                Conhecimento
              </Link>
              {row.env ? (
                <>
                  <span aria-hidden className="hidden sm:inline">/</span>
                  <Link href={`/conhecimento?area=${row.env.id}`} className="truncate hover:text-fg">
                    {areaName(row.env)}
                  </Link>
                </>
              ) : null}
              {ancestors.map((p) => (
                <Fragment key={p.id}>
                  <span aria-hidden>/</span>
                  <Link href={`/paginas/${p.id}`} className="truncate hover:text-fg">
                    {p.title}
                  </Link>
                </Fragment>
              ))}
            </>
          )}
        </nav>
        <PageMenu page={pageInfo} areas={areas} rows={rows} clientBound={Boolean(client)} />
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
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-fg-3">
          {versions[0] ? <span>Versão {versions[0].number} publicada {relativeTime(versions[0].at)}</span> : <span>Nunca publicada</span>}
          <PageActions pageId={page.id} isSkill={page.kind === 'skill'} />
        </div>
      </div>
      <BlockEditor initial={page.content} onSave={savePage.bind(null, page.id)} className="min-h-[40vh] text-[15px]" />
      {client ? null : (
        <section className="grid gap-2 border-t border-line-soft pt-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-medium text-fg-3">Subpáginas</h2>
            <NewSubpageButton parentId={page.id} />
          </div>
          {children.length ? (
            <ul className="grid gap-px">
              {children.map((c) => (
                <li key={c.id}>
                  <Link href={`/paginas/${c.id}`} className="flex h-9 items-center gap-2.5 rounded-ctl px-2 text-[13.5px] hover:bg-fill-soft">
                    <Icon name={kindIcon(c.kind)} className="size-4 shrink-0 text-fg-3" />
                    <span className="truncate">{c.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-fg-4">Nenhuma ainda. Use subpáginas para quebrar um assunto grande em partes.</p>
          )}
        </section>
      )}
      {files.length ? (
        <section className="grid gap-2 border-t border-line-soft pt-5">
          <h2 className="text-[12px] font-medium text-fg-3">Arquivos da skill</h2>
          <ul className="grid gap-1 text-[13px]">
            {files.map((f) => (
              <li key={f.path} className="flex items-center gap-3">
                <a href={`/paginas/${page.id}/arquivo?caminho=${encodeURIComponent(f.path)}`} className="font-mono text-[12.5px] text-accent hover:underline">{f.path}</a>
                <span className="ml-auto text-fg-4">{f.size < 1024 ? `${f.size} B` : `${Math.ceil(f.size / 1024)} KB`}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {versions.length ? (
        <section className="grid gap-2 border-t border-line-soft pt-5">
          <h2 className="text-[12px] font-medium text-fg-3">Versões publicadas</h2>
          <ul className="grid gap-1 text-[13px]">
            {versions.map((v) => (
              <li key={v.id} className="flex items-center gap-3">
                <b className="font-medium">Versão {v.number}</b>
                <span className="text-fg-3">{v.author ?? 'alguém'}, {relativeTime(v.at)}</span>
                <span className="ml-auto"><RestoreButton versionId={v.id} number={v.number} /></span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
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
    </div>
  );
}
