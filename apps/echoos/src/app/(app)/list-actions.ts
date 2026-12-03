'use server';

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { auditLog, priorities, statuses, taskTypes, taxonomies, taxonomyValues } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { listKey } from '@/lib/lists';
import { valueUsage } from '@/lib/list-usage';
import { getMe } from '@/lib/session';

/**
 * Ajustes: listas que a diretoria edita.
 *
 * Valor em uso por algum registro nunca é apagado, só desativado: some dos
 * formulários e continua aparecendo onde já foi escolhido. Valor que nunca foi
 * usado pode ser excluído.
 */

type Result = { ok: true } | { ok: false; error: string };

/** As listas de tarefas: o código usa a categoria, não o nome, então só nome e ordem mudam. */
export type FixedList = 'status' | 'prioridade' | 'tipo_tarefa';

async function admin() {
  const me = await getMe();
  if (!canConfigure(me)) throw new Error('Só a diretoria edita as listas.');
  return me;
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const done = (): Result => {
  revalidatePath('/', 'layout');
  return { ok: true };
};
const duplicate = (e: unknown) => (e as { code?: string })?.code === '23505' || String((e as { cause?: { code?: string } })?.cause?.code) === '23505';

/* ---------------------------------------------------------------------------
   Valores das listas livres e das de sistema (taxonomias)
   ------------------------------------------------------------------------ */

export async function addListValue(taxonomy: string, label: string): Promise<Result> {
  const me = await admin();
  const name = clean(label);
  if (!name) return { ok: false, error: 'Escreva o valor.' };
  const [list] = await db.select().from(taxonomies).where(eq(taxonomies.key, taxonomy));
  if (!list) return { ok: false, error: 'Lista não encontrada.' };
  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${taxonomyValues.position}) + 1, 0)::int` }).from(taxonomyValues).where(eq(taxonomyValues.taxonomy, taxonomy));
  try {
    const [row] = await db.insert(taxonomyValues).values({ taxonomy, label: name, position: next }).returning();
    await db.insert(auditLog).values({ entityType: 'lista', entityId: row.id, field: 'valor_criado', after: { taxonomy, label: name } as never, actorId: me.id });
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `"${name}" já existe em ${list.name}. Se estiver inativo, é só reativar.` };
    throw e;
  }
  return done();
}

export async function renameListValue(id: number, label: string): Promise<Result> {
  const me = await admin();
  const name = clean(label);
  if (!name) return { ok: false, error: 'O valor não pode ficar vazio.' };
  const [row] = await db.select().from(taxonomyValues).where(eq(taxonomyValues.id, id));
  if (!row) return { ok: false, error: 'Valor não encontrado.' };
  if (row.label === name) return { ok: true };
  try {
    await db.update(taxonomyValues).set({ label: name }).where(eq(taxonomyValues.id, id));
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `Já existe "${name}" nesta lista.` };
    throw e;
  }
  await db.insert(auditLog).values({ entityType: 'lista', entityId: id, field: 'valor_renomeado', before: row.label as never, after: name as never, actorId: me.id });
  return done();
}

export async function setListValueActive(id: number, active: boolean): Promise<Result> {
  const me = await admin();
  await db.update(taxonomyValues).set({ active }).where(eq(taxonomyValues.id, id));
  await db.insert(auditLog).values({ entityType: 'lista', entityId: id, field: 'ativo', after: active as never, actorId: me.id });
  return done();
}

/** Só some de vez o que nunca foi usado. O resto se desativa. */
export async function deleteListValue(id: number): Promise<Result> {
  const me = await admin();
  const [row] = await db.select().from(taxonomyValues).where(eq(taxonomyValues.id, id));
  if (!row) return { ok: true };
  const used = (await valueUsage([id])).get(id) ?? 0;
  if (used > 0) return { ok: false, error: `"${row.label}" está em uso em ${used} ${used === 1 ? 'registro' : 'registros'}. Desative em vez de excluir.` };
  await db.delete(taxonomyValues).where(eq(taxonomyValues.id, id));
  await db.insert(auditLog).values({ entityType: 'lista', entityId: id, field: 'valor_excluido', before: { taxonomy: row.taxonomy, label: row.label } as never, actorId: me.id });
  return done();
}

export async function reorderListValues(taxonomy: string, ids: number[]): Promise<Result> {
  await admin();
  const rows = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.taxonomy, taxonomy), inArray(taxonomyValues.id, ids)));
  if (rows.length !== ids.length) return { ok: false, error: 'A lista mudou enquanto você arrastava. Recarregue a página.' };
  await db.transaction(async (tx) => {
    for (const [position, id] of ids.entries()) await tx.update(taxonomyValues).set({ position }).where(eq(taxonomyValues.id, id));
  });
  return done();
}

/* ---------------------------------------------------------------------------
   As listas em si
   ------------------------------------------------------------------------ */

export async function createList(input: { name: string; description: string }): Promise<Result & { key?: string }> {
  const me = await admin();
  const name = clean(input.name);
  if (!name) return { ok: false, error: 'Dê um nome para a lista.' };
  const base = listKey(name);
  const taken = new Set((await db.select({ key: taxonomies.key }).from(taxonomies).where(sql`${taxonomies.key} like ${base + '%'}`)).map((r) => r.key));
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${taxonomies.position}) + 1, 0)::int` }).from(taxonomies);
  await db.insert(taxonomies).values({ key, name, description: clean(input.description) || null, position: next });
  await db.insert(auditLog).values({ entityType: 'lista', entityId: 0, field: 'lista_criada', after: { key, name } as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true, key };
}

export async function updateList(key: string, input: { name: string; description: string }): Promise<Result> {
  const me = await admin();
  const name = clean(input.name);
  if (!name) return { ok: false, error: 'O nome da lista não pode ficar vazio.' };
  const [list] = await db.select().from(taxonomies).where(eq(taxonomies.key, key));
  if (!list) return { ok: false, error: 'Lista não encontrada.' };
  await db.update(taxonomies).set({ name, description: clean(input.description) || null }).where(eq(taxonomies.key, key));
  await db.insert(auditLog).values({ entityType: 'lista', entityId: 0, field: 'lista_editada', before: { key, name: list.name } as never, after: { key, name } as never, actorId: me.id });
  return done();
}

/** Só listas criadas em Ajustes, e só se nenhum valor dela estiver em uso. */
export async function deleteList(key: string): Promise<Result> {
  const me = await admin();
  const [list] = await db.select().from(taxonomies).where(eq(taxonomies.key, key));
  if (!list) return { ok: true };
  if (list.system) return { ok: false, error: 'Esta lista é usada pelo sistema. Dá para renomear e desativar valores, mas não excluir.' };
  const values = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(eq(taxonomyValues.taxonomy, key));
  const usage = await valueUsage(values.map((v) => v.id));
  if ([...usage.values()].some((n) => n > 0)) return { ok: false, error: 'Algum valor desta lista está em uso. Desative os valores em vez de excluir a lista.' };
  await db.transaction(async (tx) => {
    await tx.delete(taxonomyValues).where(eq(taxonomyValues.taxonomy, key));
    await tx.delete(taxonomies).where(eq(taxonomies.key, key));
  });
  await db.insert(auditLog).values({ entityType: 'lista', entityId: 0, field: 'lista_excluida', before: { key, name: list.name } as never, actorId: me.id });
  return done();
}

/* ---------------------------------------------------------------------------
   Listas de tarefas (status, prioridade, tipo): nome e ordem
   ------------------------------------------------------------------------ */

export async function renameFixedValue(list: FixedList, id: number, label: string): Promise<Result> {
  const me = await admin();
  const name = clean(label);
  if (!name) return { ok: false, error: 'O nome não pode ficar vazio.' };
  try {
    if (list === 'status') await db.update(statuses).set({ name }).where(eq(statuses.id, id));
    else if (list === 'prioridade') await db.update(priorities).set({ name }).where(eq(priorities.id, id));
    else await db.update(taskTypes).set({ name }).where(eq(taskTypes.id, id));
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `Já existe "${name}".` };
    throw e;
  }
  await db.insert(auditLog).values({ entityType: 'lista', entityId: id, field: `${list}_renomeado`, after: name as never, actorId: me.id });
  return done();
}

export async function reorderFixedValues(list: Exclude<FixedList, 'tipo_tarefa'>, ids: number[]): Promise<Result> {
  await admin();
  const table = list === 'status' ? statuses : priorities;
  await db.transaction(async (tx) => {
    for (const [position, id] of ids.entries()) await tx.update(table).set({ position }).where(eq(table.id, id));
  });
  return done();
}

/** Tipo de tarefa novo: segue o mesmo fluxo de status do tipo "Tarefa". */
export async function addTaskType(label: string): Promise<Result> {
  const me = await admin();
  const name = clean(label);
  if (!name) return { ok: false, error: 'Escreva o nome do tipo.' };
  const [base] = await db.select().from(taskTypes).where(eq(taskTypes.key, 'tarefa'));
  const [fallback] = base ? [base] : await db.select().from(taskTypes).orderBy(asc(taskTypes.id)).limit(1);
  if (!fallback) return { ok: false, error: 'Cadastre os status de tarefa antes.' };
  try {
    const [row] = await db.insert(taskTypes).values({ name, schemeId: fallback.schemeId, icon: 'tarefa' }).returning();
    await db.insert(auditLog).values({ entityType: 'lista', entityId: row.id, field: 'tipo_tarefa_criado', after: name as never, actorId: me.id });
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `O tipo "${name}" já existe.` };
    throw e;
  }
  return done();
}
