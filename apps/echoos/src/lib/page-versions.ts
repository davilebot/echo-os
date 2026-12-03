import 'server-only';

import { desc, eq } from 'drizzle-orm';

import { db } from '@/db';
import { pageVersions, pages, type Doc } from '@/db/schema';

/** Primeiro parágrafo como descrição curta (a skill precisa de uma). */
export function firstParagraph(doc: Doc | null) {
  const node = (doc?.content as Array<{ type: string; content?: Array<{ text?: string; attrs?: { label?: string } }> }> | undefined)?.find((n) => n.type === 'paragraph' && n.content?.length);
  return (node?.content ?? []).map((c) => c.text ?? (c.attrs?.label ? `@${c.attrs.label}` : '')).join('').slice(0, 300);
}

/**
 * O conteúdo que vale fora do editor: a última versão publicada, se houver;
 * senão, o que está na página agora.
 */
export async function officialContent(pageId: number) {
  const [page] = await db.select().from(pages).where(eq(pages.id, pageId));
  if (!page) return null;
  const [version] = await db.select().from(pageVersions).where(eq(pageVersions.pageId, pageId)).orderBy(desc(pageVersions.number)).limit(1);
  return version?.published ? { page, title: version.title, content: version.content, version: version.number } : { page, title: page.title, content: page.content, version: null };
}
