import { eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';

import { db } from '@/db';
import { skillFiles } from '@/db/schema';

import { canSeePage } from '@/lib/access';
import { firstParagraph, officialContent } from '@/lib/page-versions';
import { docToMarkdown, skillFile } from '@/lib/markdown';
import { getMe } from '@/lib/session';

/** Baixa a página em Markdown, ou a skill como pacote .zip com o SKILL.md e os arquivos dela. Vale a última versão publicada. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const me = await getMe();
  if (!id || !(await canSeePage(me, id))) return new Response('Página não encontrada.', { status: 404 });
  const official = await officialContent(id);
  if (!official) return new Response('Página não encontrada.', { status: 404 });
  const markdown = docToMarkdown(official.content);
  const asZip = new URL(request.url).searchParams.get('formato') === 'zip' && official.page.kind === 'skill';
  if (asZip) {
    const { slug, text } = skillFile(official.title, firstParagraph(official.content) || official.title, markdown);
    const extra = await db.select({ path: skillFiles.path, content: skillFiles.content }).from(skillFiles).where(eq(skillFiles.pageId, id));
    const zip = zipSync({ [`${slug}/SKILL.md`]: strToU8(text), ...Object.fromEntries(extra.map((f) => [`${slug}/${f.path}`, new Uint8Array(f.content)])) });
    return new Response(zip, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${slug}.zip"` } });
  }
  const name = official.title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'pagina';
  return new Response(`# ${official.title}\n\n${markdown}`, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${name}.md"` } });
}
