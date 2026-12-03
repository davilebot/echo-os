'use server';

import { and, count, eq, max, or, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { environments, interactions, mentions, pages, skills, templateSteps, type PageKind } from '@/db/schema';
import { canConfigure, canSeePage } from '@/lib/access';
import { PAGE_KINDS, PAGE_STATUS, type PageStatus } from '@/lib/knowledge';
import { getMe, type Me } from '@/lib/session';

type Result = { ok: true } | { ok: false; error: string };

const refresh = () => revalidatePath('/', 'layout');

/** Área onde quem pede pode pôr uma página: as da empresa, e o próprio Pessoal. */
async function usableArea(me: Me, areaId: number) {
  const [env] = await db.select().from(environments).where(eq(environments.id, areaId));
  if (!env) return null;
  if (env.kind === 'pessoal' && env.ownerId !== me.id) return null;
  return env;
}

async function personalArea(me: Me) {
  const [env] = await db.select().from(environments).where(and(eq(environments.kind, 'pessoal'), eq(environments.ownerId, me.id)));
  if (env) return env;
  const [created] = await db.insert(environments).values({ name: 'Pessoal', kind: 'pessoal', ownerId: me.id }).returning();
  return created;
}

/* =============================================================================
   Páginas
   ========================================================================== */

/** Nova página já com área e tipo escolhidos. Sem área, cai no Pessoal de quem criou. */
export async function createKnowledgePage(input: { title?: string; areaId?: number; kind?: string }) {
  const me = await getMe();
  const env = (input.areaId ? await usableArea(me, input.areaId) : null) ?? (await personalArea(me));
  const kind = (input.kind && input.kind in PAGE_KINDS ? input.kind : 'documento') as PageKind;
  const [page] = await db
    .insert(pages)
    .values({ environmentId: env.id, title: input.title?.trim() || 'Sem título', kind, ownerId: me.id, updatedById: me.id })
    .returning({ id: pages.id });
  refresh();
  redirect(`/paginas/${page.id}`);
}

/** Muda a classificação da página: área (mover), tipo e situação. */
export async function updatePageMeta(pageId: number, patch: { areaId?: number; kind?: string; status?: string }): Promise<Result> {
  const me = await getMe();
  if (!(await canSeePage(me, pageId))) return { ok: false, error: 'Página não encontrada.' };
  const set: Partial<typeof pages.$inferInsert> = { updatedAt: new Date(), updatedById: me.id };
  if (patch.areaId !== undefined) {
    const env = await usableArea(me, patch.areaId);
    if (!env) return { ok: false, error: 'Área não encontrada.' };
    set.environmentId = env.id;
  }
  if (patch.kind !== undefined) {
    if (!(patch.kind in PAGE_KINDS)) return { ok: false, error: 'Tipo inválido.' };
    set.kind = patch.kind as PageKind;
  }
  if (patch.status !== undefined) {
    if (!(patch.status in PAGE_STATUS)) return { ok: false, error: 'Situação inválida.' };
    set.status = patch.status as PageStatus;
  }
  await db.update(pages).set(set).where(eq(pages.id, pageId));
  refresh();
  return { ok: true };
}

export async function archivePage(pageId: number, archived: boolean): Promise<Result> {
  const me = await getMe();
  if (!(await canSeePage(me, pageId))) return { ok: false, error: 'Página não encontrada.' };
  await db.update(pages).set({ archivedAt: archived ? new Date() : null, updatedById: me.id }).where(eq(pages.id, pageId));
  refresh();
  return { ok: true };
}

export async function duplicatePage(pageId: number) {
  const me = await getMe();
  if (!(await canSeePage(me, pageId))) throw new Error('Página não encontrada.');
  const [page] = await db.select().from(pages).where(eq(pages.id, pageId));
  const [copy] = await db
    .insert(pages)
    .values({ environmentId: page.environmentId, title: `${page.title} (cópia)`, icon: page.icon, kind: page.kind, status: 'rascunho', ownerId: me.id, updatedById: me.id, content: page.content })
    .returning({ id: pages.id });
  refresh();
  redirect(`/paginas/${copy.id}`);
}

/** O que impede apagar de vez: a página é usada em outro lugar do sistema. */
async function pageUses(pageId: number) {
  const [[steps], [skill], [ata]] = await Promise.all([
    db.select({ n: count() }).from(templateSteps).where(eq(templateSteps.instructionsPageId, pageId)),
    db.select({ n: count() }).from(skills).where(eq(skills.pageId, pageId)),
    db.select({ n: count() }).from(interactions).where(eq(interactions.pageId, pageId)),
  ]);
  const uses: string[] = [];
  if (steps.n) uses.push(`é a instrução de ${steps.n} ${steps.n === 1 ? 'passo de rotina' : 'passos de rotina'}`);
  if (skill.n) uses.push('é uma skill cadastrada');
  if (ata.n) uses.push('é a ata de uma interação com cliente');
  return uses;
}

/** Apagar de vez. Só quem é dono ou a diretoria, e só se nada no sistema depende dela. */
export async function deletePage(pageId: number): Promise<Result> {
  const me = await getMe();
  if (!(await canSeePage(me, pageId))) return { ok: false, error: 'Página não encontrada.' };
  const [page] = await db.select().from(pages).where(eq(pages.id, pageId));
  if (page.ownerId !== me.id && !canConfigure(me)) return { ok: false, error: 'Só quem é dono da página ou a diretoria pode apagar. Você pode arquivar.' };
  const uses = await pageUses(pageId);
  if (uses.length) return { ok: false, error: `Não dá para apagar: a página ${uses.join(' e ')}. Arquive em vez de apagar.` };
  await db.transaction(async (tx) => {
    await tx.delete(mentions).where(or(and(eq(mentions.sourceType, 'pagina'), eq(mentions.sourceId, pageId)), and(eq(mentions.targetType, 'pagina'), eq(mentions.targetId, pageId))));
    await tx.update(pages).set({ parentId: null }).where(eq(pages.parentId, pageId));
    await tx.delete(pages).where(eq(pages.id, pageId));
  });
  refresh();
  return { ok: true };
}

/* =============================================================================
   Áreas
   ========================================================================== */

export async function createArea(name: string): Promise<Result & { id?: number }> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria cria áreas.' };
  const clean = name.trim();
  if (!clean) return { ok: false, error: 'Dê um nome à área.' };
  const [{ last }] = await db.select({ last: max(environments.position) }).from(environments);
  const [env] = await db.insert(environments).values({ name: clean, kind: 'empresa', position: (last ?? 0) + 1 }).returning({ id: environments.id });
  refresh();
  return { ok: true, id: env.id };
}

export async function renameArea(areaId: number, name: string): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria renomeia áreas.' };
  const clean = name.trim();
  if (!clean) return { ok: false, error: 'Dê um nome à área.' };
  const [env] = await db.select().from(environments).where(eq(environments.id, areaId));
  if (!env || env.kind === 'pessoal') return { ok: false, error: 'Esta área não pode ser renomeada.' };
  await db.update(environments).set({ name: clean }).where(eq(environments.id, areaId));
  refresh();
  return { ok: true };
}

/** Apaga a área; as páginas dela (arquivadas também) vão para `moveTo`. */
export async function deleteArea(areaId: number, moveTo?: number): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria apaga áreas.' };
  const [env] = await db.select().from(environments).where(eq(environments.id, areaId));
  if (!env || env.kind === 'pessoal') return { ok: false, error: 'O Pessoal não pode ser apagado.' };
  const [{ n }] = await db.select({ n: count() }).from(pages).where(eq(pages.environmentId, areaId));
  if (n) {
    const target = moveTo && moveTo !== areaId ? await usableArea(me, moveTo) : null;
    if (!target || target.kind === 'pessoal') return { ok: false, error: 'Escolha para qual área vão as páginas.' };
    await db.update(pages).set({ environmentId: target.id }).where(eq(pages.environmentId, areaId));
  }
  await db.delete(environments).where(eq(environments.id, areaId));
  refresh();
  return { ok: true };
}

/** Sobe ou desce a área uma posição na lista. */
export async function moveArea(areaId: number, direction: -1 | 1): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria reordena áreas.' };
  const list = await db
    .select({ id: environments.id })
    .from(environments)
    .where(sql`${environments.kind} <> 'pessoal'`)
    .orderBy(environments.position, environments.id);
  const from = list.findIndex((e) => e.id === areaId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= list.length) return { ok: true };
  [list[from], list[to]] = [list[to], list[from]];
  await db.transaction(async (tx) => {
    for (const [position, e] of list.entries()) await tx.update(environments).set({ position }).where(eq(environments.id, e.id));
  });
  refresh();
  return { ok: true };
}
