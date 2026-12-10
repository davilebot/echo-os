import 'server-only';

import { and, asc, eq, inArray, or } from 'drizzle-orm';

import { db } from '@/db';
import { recordValues, taxonomies, taxonomyValues, type ListTarget } from '@/db/schema';

export type ListOption = { id: number; name: string; active: boolean };
export type CustomList = { key: string; name: string; options: ListOption[] };

/**
 * Opções de cada lista para os formulários, na ordem de Ajustes. Valor dentro
 * de outro aparece como "Sul › PR". Inativos só vêm se estiverem em `keep`
 * (já escolhidos num registro), para o formulário não apagar sem querer.
 */
export async function listOptions(keys: string[], keep: number[] = []): Promise<Record<string, ListOption[]>> {
  if (!keys.length) return {};
  const ids = keep.filter(Boolean);
  const rows = await db
    .select({ id: taxonomyValues.id, taxonomy: taxonomyValues.taxonomy, label: taxonomyValues.label, active: taxonomyValues.active, parentId: taxonomyValues.parentId })
    .from(taxonomyValues)
    .where(and(inArray(taxonomyValues.taxonomy, keys), ids.length ? or(eq(taxonomyValues.active, true), inArray(taxonomyValues.id, ids)) : eq(taxonomyValues.active, true)))
    .orderBy(asc(taxonomyValues.position), asc(taxonomyValues.label));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: Record<string, ListOption[]> = Object.fromEntries(keys.map((k) => [k, []]));
  for (const r of rows) {
    const parent = r.parentId ? byId.get(r.parentId) : undefined;
    out[r.taxonomy]?.push({ id: r.id, name: parent ? `${parent.label} › ${r.label}` : r.label, active: r.active });
  }
  return out;
}

/** Listas criadas em Ajustes que aparecem como campo da empresa ou do contato, com o que cada registro escolheu. */
export async function customLists(entity: ListTarget, entityIds: number[]) {
  const lists = await db.select({ key: taxonomies.key, name: taxonomies.name }).from(taxonomies).where(eq(taxonomies.appliesTo, entity)).orderBy(asc(taxonomies.position), asc(taxonomies.name));
  const chosen = lists.length && entityIds.length ? await db.select().from(recordValues).where(inArray(recordValues.entityId, entityIds)).then((r) => r.filter((x) => x.entity === entity)) : [];
  const options = await listOptions(lists.map((l) => l.key), chosen.map((c) => c.valueId));
  return {
    lists: lists.map((l): CustomList => ({ ...l, options: options[l.key] ?? [] })),
    /** entityId → chave da lista → id do valor. */
    chosen: chosen.reduce<Record<number, Record<string, number>>>((acc, c) => ({ ...acc, [c.entityId]: { ...acc[c.entityId], [c.taxonomy]: c.valueId } }), {}),
  };
}
