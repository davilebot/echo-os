'use server';

import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { auditLog, contacts, priorities, recordValues, statuses, taskTypes, taxonomies, taxonomyValues, type ListField, type ListTarget } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { findValue, listKey, sameText } from '@/lib/lists';
import { REFERENCES, valueUsage } from '@/lib/list-usage';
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

/** Liga ao cargo da lista os contatos cujo cargo escrito casa com um nome ou apelido. Roda depois de mexer em Cargos. */
async function linkContactTitles() {
  const loose = await db.select({ id: contacts.id, title: contacts.title }).from(contacts).where(and(isNull(contacts.titleId), isNotNull(contacts.title)));
  if (!loose.length) return;
  const cargos = await db.select().from(taxonomyValues).where(and(eq(taxonomyValues.taxonomy, 'cargo'), eq(taxonomyValues.active, true)));
  for (const c of loose) {
    const hit = findValue(cargos, c.title!);
    if (hit) await db.update(contacts).set({ titleId: hit.id }).where(eq(contacts.id, c.id));
  }
}
/** Violação de índice único (o Drizzle embrulha o erro do Postgres em `cause`). */
const duplicate = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return (err.cause?.code ?? err.code) === '23505';
};

/** Mesmo nome ou apelido de outro valor da lista, ignorando acento e caixa. */
async function clashIn(taxonomy: string, label: string, exceptId?: number) {
  const rows = await db.select({ id: taxonomyValues.id, label: taxonomyValues.label, aliases: taxonomyValues.aliases, active: taxonomyValues.active }).from(taxonomyValues).where(eq(taxonomyValues.taxonomy, taxonomy));
  const hit = findValue(rows.filter((r) => r.id !== exceptId), label);
  if (!hit) return null;
  if (sameText(hit.label) !== sameText(label)) return `"${label}" já é apelido de "${hit.label}" nesta lista.`;
  return hit.active ? `"${hit.label}" já existe nesta lista.` : `"${hit.label}" já existe nesta lista, inativo. É só reativar.`;
}

/* ---------------------------------------------------------------------------
   Valores das listas livres e das de sistema (taxonomias)
   ------------------------------------------------------------------------ */

export async function addListValue(taxonomy: string, label: string): Promise<Result> {
  const me = await admin();
  const name = clean(label);
  if (!name) return { ok: false, error: 'Escreva o valor.' };
  const [list] = await db.select().from(taxonomies).where(eq(taxonomies.key, taxonomy));
  if (!list) return { ok: false, error: 'Lista não encontrada.' };
  const clash = await clashIn(taxonomy, name);
  if (clash) return { ok: false, error: clash };
  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${taxonomyValues.position}) + 1, 0)::int` }).from(taxonomyValues).where(eq(taxonomyValues.taxonomy, taxonomy));
  try {
    const [row] = await db.insert(taxonomyValues).values({ taxonomy, label: name, position: next }).returning();
    await db.insert(auditLog).values({ entityType: 'lista', entityId: row.id, field: 'valor_criado', after: { taxonomy, label: name } as never, actorId: me.id });
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `"${name}" já existe em ${list.name}. Se estiver inativo, é só reativar.` };
    throw e;
  }
  if (taxonomy === 'cargo') await linkContactTitles();
  return done();
}

export async function renameListValue(id: number, label: string): Promise<Result> {
  const me = await admin();
  const name = clean(label);
  if (!name) return { ok: false, error: 'O valor não pode ficar vazio.' };
  const [row] = await db.select().from(taxonomyValues).where(eq(taxonomyValues.id, id));
  if (!row) return { ok: false, error: 'Valor não encontrado.' };
  if (row.label === name) return { ok: true };
  const clash = await clashIn(row.taxonomy, name, id);
  if (clash) return { ok: false, error: `${clash} Para juntar os dois, use Mesclar.` };
  try {
    await db.update(taxonomyValues).set({ label: name }).where(eq(taxonomyValues.id, id));
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `Já existe "${name}" nesta lista.` };
    throw e;
  }
  await db.insert(auditLog).values({ entityType: 'lista', entityId: id, field: 'valor_renomeado', before: row.label as never, after: name as never, actorId: me.id });
  if (row.taxonomy === 'cargo') await linkContactTitles();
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
  const pointing = (await db.select({ name: taxonomies.name, fields: taxonomies.fields }).from(taxonomies)).filter((t) => t.fields.some((f) => f.list === key));
  if (pointing.length) return { ok: false, error: `${pointing.map((p) => p.name).join(', ')} usa esta lista num campo. Tire o campo antes.` };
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
  if (!base) return { ok: false, error: 'Falta o tipo "Tarefa" no banco.' };
  try {
    const [row] = await db.insert(taskTypes).values({ name, schemeId: base.schemeId, icon: 'tarefa' }).returning();
    await db.insert(auditLog).values({ entityType: 'lista', entityId: row.id, field: 'tipo_tarefa_criado', after: name as never, actorId: me.id });
  } catch (e) {
    if (duplicate(e)) return { ok: false, error: `O tipo "${name}" já existe.` };
    throw e;
  }
  return done();
}

/* ---------------------------------------------------------------------------
   Estrutura: detalhes do valor, campos da lista e mesclar
   ------------------------------------------------------------------------ */

export type ValueDetails = { description: string; aliases: string[]; parentId: number | null; attrs: Record<string, string | number> };

/** Descrição, apelidos, valor pai e respostas aos campos da lista. */
export async function updateListValue(id: number, input: ValueDetails): Promise<Result> {
  const me = await admin();
  const [row] = await db.select().from(taxonomyValues).where(eq(taxonomyValues.id, id));
  if (!row) return { ok: false, error: 'Valor não encontrado.' };
  const [list] = await db.select().from(taxonomies).where(eq(taxonomies.key, row.taxonomy));
  const aliases = [...new Map(input.aliases.map(clean).filter(Boolean).filter((a) => sameText(a) !== sameText(row.label)).map((a) => [sameText(a), a])).values()];
  const siblings = await db.select({ id: taxonomyValues.id, label: taxonomyValues.label, aliases: taxonomyValues.aliases, parentId: taxonomyValues.parentId }).from(taxonomyValues).where(eq(taxonomyValues.taxonomy, row.taxonomy));
  for (const a of aliases) {
    const clash = findValue(siblings.filter((s) => s.id !== id), a);
    if (clash) return { ok: false, error: `"${a}" já é ${sameText(clash.label) === sameText(a) ? 'um valor' : 'apelido de ' + clash.label} nesta lista. Para juntar os dois, use Mesclar.` };
  }
  let parentId = list?.nested ? input.parentId : null;
  if (parentId) {
    // Não deixa formar ciclo: o pai não pode estar dentro deste valor.
    const byId = new Map(siblings.map((s) => [s.id, s]));
    for (let at: number | null = parentId; at; at = byId.get(at)?.parentId ?? null) if (at === id) return { ok: false, error: 'Um valor não pode ficar dentro dele mesmo.' };
    if (!byId.has(parentId)) parentId = null;
  }
  const fields = list?.fields ?? [];
  const attrs: Record<string, string | number> = {};
  for (const f of fields) {
    const v = input.attrs[f.key];
    if (v === undefined || v === null || v === '') continue;
    if (f.type === 'numero') {
      const n = Number(String(v).replace(',', '.'));
      if (!Number.isFinite(n)) return { ok: false, error: `${f.label} precisa ser um número.` };
      attrs[f.key] = n;
    } else if (f.type === 'lista') {
      const [hit] = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, Number(v)), eq(taxonomyValues.taxonomy, f.list ?? '')));
      if (!hit) return { ok: false, error: `Escolha ${f.label} da lista.` };
      attrs[f.key] = hit.id;
    } else attrs[f.key] = clean(String(v)).slice(0, 500);
  }
  const next = { description: clean(input.description) || null, aliases, parentId, attrs };
  await db.update(taxonomyValues).set(next).where(eq(taxonomyValues.id, id));
  if (row.taxonomy === 'cargo') await linkContactTitles();
  await db.insert(auditLog).values({ entityType: 'lista', entityId: id, field: 'valor_detalhes', before: { description: row.description, aliases: row.aliases, parentId: row.parentId, attrs: row.attrs } as never, after: next as never, actorId: me.id });
  return done();
}

/**
 * Junta dois valores da mesma lista: tudo que usava `fromId` passa a usar
 * `intoId`, e o nome antigo vira apelido. É o jeito de limpar duplicados.
 */
export async function mergeListValues(fromId: number, intoId: number): Promise<Result> {
  const me = await admin();
  if (fromId === intoId) return { ok: false, error: 'Escolha outro valor.' };
  const rows = await db.select().from(taxonomyValues).where(inArray(taxonomyValues.id, [fromId, intoId]));
  const from = rows.find((r) => r.id === fromId);
  const into = rows.find((r) => r.id === intoId);
  if (!from || !into || from.taxonomy !== into.taxonomy) return { ok: false, error: 'Só dá para mesclar valores da mesma lista.' };
  await db.transaction(async (tx) => {
    // Critério do ICP que já tinha os dois viraria repetido.
    await tx.execute(sql`delete from icp_criteria c where c.value_id = ${fromId} and exists (select 1 from icp_criteria d where d.version_id = c.version_id and d.operator = c.operator and d.value_id = ${intoId})`);
    // Destino que está dentro da origem herda o pai dela; senão a troca abaixo o faria pai de si mesmo.
    if (into.parentId === fromId) await tx.update(taxonomyValues).set({ parentId: from.parentId }).where(eq(taxonomyValues.id, intoId));
    for (const [table, column] of REFERENCES) await tx.execute(sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${intoId} where ${sql.identifier(column)} = ${fromId}`);
    // Campos de outras listas que apontam para esta (ex.: Área de cada cargo).
    const pointing = await tx.select({ key: taxonomies.key, fields: taxonomies.fields }).from(taxonomies);
    for (const l of pointing)
      for (const f of l.fields.filter((f) => f.type === 'lista' && f.list === from.taxonomy))
        await tx.execute(sql`update taxonomy_values set attrs = jsonb_set(attrs, ${`{${f.key}}`}::text[], ${String(intoId)}::jsonb) where taxonomy = ${l.key} and attrs->>${f.key} = ${String(fromId)}`);
    const aliases = [...new Map([...into.aliases, from.label, ...from.aliases].filter((a) => sameText(a) !== sameText(into.label)).map((a) => [sameText(a), a])).values()];
    await tx.update(taxonomyValues).set({ aliases, description: into.description ?? from.description }).where(eq(taxonomyValues.id, intoId));
    await tx.delete(taxonomyValues).where(eq(taxonomyValues.id, fromId));
    await tx.insert(auditLog).values({ entityType: 'lista', entityId: intoId, field: 'valor_mesclado', before: { id: fromId, label: from.label } as never, after: { id: intoId, label: into.label } as never, actorId: me.id });
  });
  if (into.taxonomy === 'cargo') await linkContactTitles();
  return done();
}

export type ListStructure = { nested: boolean; fields: ListField[]; appliesTo: ListTarget | null };

/** Se os valores ficam uns dentro dos outros, que campos cada valor tem e, nas listas criadas aqui, onde a lista aparece. */
export async function updateListStructure(key: string, input: ListStructure): Promise<Result> {
  const me = await admin();
  const [list] = await db.select().from(taxonomies).where(eq(taxonomies.key, key));
  if (!list) return { ok: false, error: 'Lista não encontrada.' };
  const known = new Set((await db.select({ key: taxonomies.key }).from(taxonomies)).map((t) => t.key));
  const fields: ListField[] = [];
  for (const f of input.fields) {
    const label = clean(f.label);
    if (!label) return { ok: false, error: 'Todo campo precisa de um nome.' };
    if (!['texto', 'numero', 'lista'].includes(f.type)) return { ok: false, error: 'Tipo de campo inválido.' };
    if (f.type === 'lista' && (!f.list || !known.has(f.list) || f.list === key)) return { ok: false, error: `Escolha de qual lista vem ${label}.` };
    // A chave fica fixa depois de criada: renomear o campo não perde as respostas.
    let fieldKey = f.key || listKey(label);
    for (let n = 2; fields.some((x) => x.key === fieldKey); n++) fieldKey = `${listKey(label)}_${n}`;
    fields.push({ key: fieldKey, label, type: f.type, ...(f.type === 'lista' ? { list: f.list } : {}) });
  }
  const appliesTo = list.system ? null : input.appliesTo === 'empresa' || input.appliesTo === 'contato' ? input.appliesTo : null;
  if (list.appliesTo && list.appliesTo !== appliesTo) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(recordValues).where(eq(recordValues.taxonomy, key));
    if (n) return { ok: false, error: `${n} ${n === 1 ? 'registro já escolheu' : 'registros já escolheram'} um valor desta lista. Ela continua onde está.` };
  }
  await db.transaction(async (tx) => {
    await tx.update(taxonomies).set({ nested: input.nested, fields, appliesTo }).where(eq(taxonomies.key, key));
    if (!input.nested) await tx.update(taxonomyValues).set({ parentId: null }).where(eq(taxonomyValues.taxonomy, key));
  });
  await db.insert(auditLog).values({ entityType: 'lista', entityId: 0, field: 'lista_estrutura', before: { key, nested: list.nested, fields: list.fields, appliesTo: list.appliesTo } as never, after: { key, nested: input.nested, fields, appliesTo } as never, actorId: me.id });
  return done();
}

/**
 * Cargo escrito à mão que não está na lista: vira valor novo (`intoId` nulo)
 * ou apelido de um cargo que já existe. Os contatos com essa grafia se ligam na hora.
 */
export async function adoptTitle(title: string, intoId: number | null): Promise<Result> {
  const me = await admin();
  const label = clean(title);
  if (!label) return { ok: false, error: 'Cargo vazio.' };
  if (!intoId) return addListValue('cargo', label);
  const [into] = await db.select().from(taxonomyValues).where(and(eq(taxonomyValues.id, intoId), eq(taxonomyValues.taxonomy, 'cargo')));
  if (!into) return { ok: false, error: 'Cargo não encontrado.' };
  const clash = await clashIn('cargo', label, intoId);
  if (clash) return { ok: false, error: clash };
  if (!into.aliases.some((a) => sameText(a) === sameText(label))) await db.update(taxonomyValues).set({ aliases: [...into.aliases, label] }).where(eq(taxonomyValues.id, intoId));
  await linkContactTitles();
  await db.insert(auditLog).values({ entityType: 'lista', entityId: intoId, field: 'apelido_de_contato', after: label as never, actorId: me.id });
  return done();
}
