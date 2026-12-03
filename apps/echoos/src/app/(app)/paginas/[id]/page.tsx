import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { savePage } from '@/app/(app)/task-actions';
import { BlockEditor } from '@/components/editor/BlockEditor';
import { Badge } from '@/components/ui';
import { db } from '@/db';
import { accounts, environments, mentions, organizations, pageVersions, pages, people, skillFiles, tasks } from '@/db/schema';
import { canSeePage } from '@/lib/access';
import { relativeTime } from '@/lib/format';
import { getMe } from '@/lib/session';
import { PageActions, RestoreButton } from './PageActions';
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
  const [client] = page.entityType === 'conta' && page.entityId ? await db.select({ id: accounts.id, name: organizations.tradeName }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(eq(accounts.id, page.entityId)) : [];

  return (
    <div className="mx-auto grid w-full max-w-[760px] gap-8 px-5 pt-10 pb-36 md:px-12">
      <nav className="flex items-center gap-1.5 text-[12.5px] text-fg-3">
        {client ? <Link href={`/clientes/${client.id}`} className="hover:text-fg">{client.name}</Link> : <Link href="/conhecimento" className="hover:text-fg">Conhecimento</Link>}
        {row.env ? <span>/ {row.env.kind === 'pessoal' ? 'Pessoal' : row.env.name}</span> : null}
      </nav>
      <div className="grid gap-3">
        <TitleInput id={page.id} title={page.title} />
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-fg-3">
          <Badge>{page.kind}</Badge>
          {page.status !== 'vigente' ? <Badge tone="amber">{page.status}</Badge> : null}
          {row.owner ? <span>Dono: {row.owner}</span> : null}
          <span>· editada {relativeTime(page.updatedAt)}</span>
          {versions[0] ? <span>· versão {versions[0].number} publicada {relativeTime(versions[0].at)}</span> : <span>· nunca publicada</span>}
        </div>
        <PageActions pageId={page.id} isSkill={page.kind === 'skill'} status={page.status} />
      </div>
      <BlockEditor initial={page.content} onSave={savePage.bind(null, page.id)} className="min-h-[40vh] text-[15px]" />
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
  );
}
