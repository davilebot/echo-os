import { and, eq } from 'drizzle-orm';

import { db } from '@/db';
import { skillFiles } from '@/db/schema';
import { canSeePage } from '@/lib/access';
import { getMe } from '@/lib/session';

/** Baixa um arquivo guardado com a skill. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const path = new URL(request.url).searchParams.get('caminho') ?? '';
  const me = await getMe();
  if (!id || !(await canSeePage(me, id))) return new Response('Arquivo não encontrado.', { status: 404 });
  const [file] = await db.select().from(skillFiles).where(and(eq(skillFiles.pageId, id), eq(skillFiles.path, path)));
  if (!file) return new Response('Arquivo não encontrado.', { status: 404 });
  const name = path.split('/').pop()!.replace(/"/g, '');
  return new Response(new Uint8Array(file.content), { headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${name}"` } });
}
