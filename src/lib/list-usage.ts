import 'server-only';

import { sql } from 'drizzle-orm';

import { db } from '@/db';

/**
 * Todas as colunas que apontam para um valor de lista. Coluna nova que
 * referencia `taxonomy_values` entra aqui, senão o valor pode ser excluído
 * achando que ninguém usa (a chave estrangeira barra, mas com erro feio).
 */
export const REFERENCES: Array<[table: string, column: string]> = [
  ['organizations', 'segment_id'],
  ['organizations', 'size_id'],
  ['accounts', 'origin_id'],
  ['health_signals', 'reason_id'],
  ['interactions', 'type_id'],
  ['contract_changes', 'reason_id'],
  ['task_blocks', 'reason_id'],
  ['icp_criteria', 'value_id'],
  ['delivered_items', 'reason_id'],
  ['contacts', 'title_id'],
  ['record_values', 'value_id'],
  ['deliveries', 'topic_id'],
  ['delivery_reviews', 'reason_id'],
  // Valor com outros dentro dele (Sul › PR) conta como em uso.
  ['taxonomy_values', 'parent_id'],
];

/** Quantos registros usam cada valor. Sem `ids`, conta todos. */
export async function valueUsage(ids?: number[]): Promise<Map<number, number>> {
  if (ids && !ids.length) return new Map();
  const union = sql.raw(REFERENCES.map(([t, c]) => `select ${c} as value_id from ${t} where ${c} is not null`).join(' union all '));
  const filter = ids ? sql`where value_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const rows = await db.execute<{ value_id: number; n: number }>(sql`select value_id, count(*)::int as n from (${union}) u ${filter} group by value_id`);
  return new Map(rows.map((r) => [Number(r.value_id), Number(r.n)]));
}
