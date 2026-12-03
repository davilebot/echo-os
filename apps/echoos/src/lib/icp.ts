import 'server-only';

import { and, asc, desc, eq, inArray, isNotNull, lte, ne } from 'drizzle-orm';

import { db } from '@/db';
import { icpCriteria, icpVersions, taxonomyValues } from '@/db/schema';

export type Dimension = 'segmento' | 'regiao' | 'porte' | 'cargo' | 'area' | 'senioridade';
export type Operator = 'incluir' | 'excluir' | 'obrigatorio';
export const DIMENSIONS: Dimension[] = ['segmento', 'regiao', 'porte', 'cargo', 'area', 'senioridade'];
export const OPERATORS: Operator[] = ['incluir', 'excluir', 'obrigatorio'];

export type Criterion = { dimension: Dimension; operator: Operator; value: string };
const key = (c: Criterion) => `${c.dimension}|${c.operator}|${c.value.toLowerCase()}`;

/** O que mudou de uma versão para a seguinte, critério a critério. */
export function diffCriteria(before: Criterion[], after: Criterion[]) {
  const had = new Set(before.map(key));
  const has = new Set(after.map(key));
  return { added: after.filter((c) => !had.has(key(c))), removed: before.filter((c) => !has.has(key(c))) };
}

/**
 * A versão que valia numa data: a última aprovada com início de uso até aquele dia.
 * Serve para entregas retroativas: a parcial fica presa ao ICP que valia quando foi entregue.
 */
export async function icpOnDate(accountId: number, on: string) {
  const [row] = await db
    .select()
    .from(icpVersions)
    .where(and(eq(icpVersions.accountId, accountId), ne(icpVersions.status, 'rascunho'), isNotNull(icpVersions.effectiveOn), lte(icpVersions.effectiveOn, on)))
    .orderBy(desc(icpVersions.effectiveOn), desc(icpVersions.number))
    .limit(1);
  return row ?? null;
}

/** Todas as versões da conta com seus critérios, da mais nova para a mais antiga. */
export async function icpHistory(accountId: number) {
  const versions = await db.select().from(icpVersions).where(eq(icpVersions.accountId, accountId)).orderBy(desc(icpVersions.number));
  const rows = versions.length
    ? await db
        .select({ versionId: icpCriteria.versionId, dimension: icpCriteria.dimension, operator: icpCriteria.operator, value: taxonomyValues.label })
        .from(icpCriteria)
        .innerJoin(taxonomyValues, eq(taxonomyValues.id, icpCriteria.valueId))
        .where(inArray(icpCriteria.versionId, versions.map((v) => v.id)))
        .orderBy(asc(taxonomyValues.label))
    : [];
  const withCriteria = versions.map((v) => ({ ...v, criteria: rows.filter((r) => r.versionId === v.id).map(({ dimension, operator, value }) => ({ dimension, operator, value })) }));
  // Cada versão aprovada comparada com a aprovada anterior; o rascunho, com a vigente.
  return withCriteria.map((v) => {
    const previous = withCriteria.find((p) => p.number < v.number && p.status !== 'rascunho');
    return { ...v, changes: previous ? diffCriteria(previous.criteria, v.criteria) : null };
  });
}

export type IcpVersion = Awaited<ReturnType<typeof icpHistory>>[number];
