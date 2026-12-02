import { and, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { environments, pages } from '@/db/schema';
import { getMe } from '@/lib/session';

/** Cria a página no ambiente pessoal de quem pediu e abre para escrever. */
export async function GET(request: Request) {
  const me = await getMe();
  const titulo = new URL(request.url).searchParams.get('titulo')?.trim() || 'Sem título';
  let [env] = await db.select().from(environments).where(and(eq(environments.kind, 'pessoal'), eq(environments.ownerId, me.id)));
  if (!env) [env] = await db.insert(environments).values({ name: 'Pessoal', kind: 'pessoal', ownerId: me.id }).returning();
  const [page] = await db.insert(pages).values({ environmentId: env.id, title: titulo, kind: 'nota', ownerId: me.id, updatedById: me.id }).returning({ id: pages.id });
  redirect(`/paginas/${page.id}`);
}
