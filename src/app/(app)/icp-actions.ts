'use server';

import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { accountContacts, auditLog, icpCriteria, icpExamples, icpVersions, organizations, taxonomyValues } from '@/db/schema';
import { canSeeAccount } from '@/lib/access';
import { DIMENSIONS, OPERATORS, type Dimension, type Operator } from '@/lib/icp';
import { getMe } from '@/lib/session';
import { answerDecision } from './task-actions';
import { findValue, sameText } from '@/lib/lists';

const DIMENSION_NAME: Record<Dimension, string> = { segmento: 'Segmento', estado: 'Estado', regiao: 'Região', porte: 'Porte', cargo: 'Cargo', area: 'Área', senioridade: 'Senioridade' };

type Result = { ok: true } | { ok: false; error: string };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function versionFor(versionId: number) {
  const me = await getMe();
  const [v] = await db.select().from(icpVersions).where(eq(icpVersions.id, versionId));
  if (!v || !(await canSeeAccount(me, v.accountId))) return { me, v: null };
  return { me, v };
}

/**
 * Abre o rascunho da próxima versão, partindo da vigente. Se já houver rascunho,
 * devolve o mesmo (abrir duas vezes não cria dois). Revisar um ICP aprovado pede motivo.
 */
export async function openIcpDraft(accountId: number, reason: string): Promise<Result & { versionId?: number }> {
  const me = await getMe();
  if (!(await canSeeAccount(me, accountId))) return { ok: false, error: 'Sem acesso a este cliente.' };
  const versions = await db.select().from(icpVersions).where(eq(icpVersions.accountId, accountId));
  const draft = versions.find((v) => v.status === 'rascunho');
  if (draft) return { ok: true, versionId: draft.id };
  const current = versions.find((v) => v.status === 'vigente');
  if (current && !reason.trim()) return { ok: false, error: 'Diga por que o ICP vai mudar.' };
  const number = Math.max(0, ...versions.map((v) => v.number)) + 1;
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(icpVersions)
      .values({ accountId, number, status: 'rascunho', reason: reason.trim() || null, grayArea: current?.grayArea ?? null, contactsPerCompany: current?.contactsPerCompany ?? null, createdById: me.id })
      .returning({ id: icpVersions.id });
    if (current) {
      const criteria = await tx.select().from(icpCriteria).where(eq(icpCriteria.versionId, current.id));
      if (criteria.length) await tx.insert(icpCriteria).values(criteria.map(({ dimension, operator, valueId }) => ({ versionId: row.id, dimension, operator, valueId })));
      const examples = await tx.select().from(icpExamples).where(eq(icpExamples.versionId, current.id));
      if (examples.length) await tx.insert(icpExamples).values(examples.map(({ organizationId, verdict, reason: why }) => ({ versionId: row.id, organizationId, verdict, reason: why })));
    }
    return row.id;
  });
  revalidatePath(`/clientes/${accountId}`);
  return { ok: true, versionId: id };
}

export type IcpDraftInput = {
  /** Valores por dimensão e operador, como a pessoa digitou (um por linha ou separados por vírgula). */
  criteria: Partial<Record<Dimension, Partial<Record<Operator, string>>>>;
  grayArea: string;
  contactsPerCompany: number | null;
  reason: string;
  /** Uma empresa por linha: nome ou CNPJ, e o motivo depois de ponto e vírgula. Ausente: não mexe nos exemplos. */
  examples?: { entra: string; fica_fora: string };
  /** Valores que a pessoa confirmou cadastrar nas listas, como "cargo:Head de growth". */
  createMissing?: string[];
};

/** "Empresa X; motivo" vira { name, cnpj, reason }. CNPJ com 14 números é reconhecido em qualquer formato. */
function parseExamples(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf(';');
      const who = (at < 0 ? line : line.slice(0, at)).trim();
      const digits = who.replace(/\D/g, '');
      return { name: who, cnpj: digits.length === 14 && /^[\d./\s-]+$/.test(who) ? digits : null, reason: at < 0 ? '' : line.slice(at + 1).trim() };
    });
}

const splitValues = (text: string | undefined) => [...new Set((text ?? '').split(/[,\n;]/).map((v) => v.trim()).filter(Boolean))];

/** Salva o rascunho inteiro. Valor que não está na lista (nem como apelido) só entra se a pessoa confirmar. */
export async function saveIcpDraft(versionId: number, input: IcpDraftInput): Promise<Result | { ok: false; error: string; missing: Array<{ key: string; text: string }> }> {
  const { v } = await versionFor(versionId);
  if (!v) return { ok: false, error: 'Sem acesso a este ICP.' };
  if (v.status !== 'rascunho') return { ok: false, error: 'Só o rascunho pode ser editado. Abra uma nova versão.' };
  if (input.contactsPerCompany !== null && (!Number.isInteger(input.contactsPerCompany) || input.contactsPerCompany < 1 || input.contactsPerCompany > 50)) return { ok: false, error: 'Contatos por empresa: de 1 a 50.' };
  const wanted = DIMENSIONS.flatMap((dimension) => OPERATORS.flatMap((operator) => splitValues(input.criteria[dimension]?.[operator]).map((label) => ({ dimension, operator, label }))));
  // Valor novo só entra na lista com confirmação: o ICP casa pelo nome ou por um apelido e pergunta pelo resto.
  const known = wanted.length ? await db.select().from(taxonomyValues).where(inArray(taxonomyValues.taxonomy, DIMENSIONS)) : [];
  const missing = new Map<string, { dimension: Dimension; label: string }>();
  for (const w of wanted) if (!findValue(known.filter((k) => k.taxonomy === w.dimension), w.label)) missing.set(`${w.dimension}:${sameText(w.label)}`, w);
  const confirmed = new Set((input.createMissing ?? []).map((k) => { const at = k.indexOf(':'); return `${k.slice(0, at)}:${sameText(k.slice(at + 1))}`; }));
  const pending = [...missing.entries()].filter(([k]) => !confirmed.has(k));
  if (pending.length) return { ok: false, error: `Não está nas listas: ${pending.map(([, m]) => `${DIMENSION_NAME[m.dimension]} ${m.label}`).join(', ')}.`, missing: pending.map(([, m]) => ({ key: `${m.dimension}:${m.label}`, text: `${DIMENSION_NAME[m.dimension]}: ${m.label}` })) };
  for (const m of missing.values()) {
    const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${taxonomyValues.position}) + 1, 0)::int` }).from(taxonomyValues).where(eq(taxonomyValues.taxonomy, m.dimension));
    const [row] = await db.insert(taxonomyValues).values({ taxonomy: m.dimension, label: m.label, position: next }).onConflictDoNothing().returning();
    if (row) known.push(row);
  }
  const rows: Array<typeof icpCriteria.$inferInsert> = [];
  for (const w of wanted) {
    const hit = findValue(known.filter((k) => k.taxonomy === w.dimension), w.label)!;
    if (!rows.some((r) => r.operator === w.operator && r.valueId === hit.id)) rows.push({ versionId, dimension: w.dimension, operator: w.operator, valueId: hit.id });
  }
  await db.transaction(async (tx) => {
    await tx.delete(icpCriteria).where(eq(icpCriteria.versionId, versionId));
    if (rows.length) await tx.insert(icpCriteria).values(rows);
    if (input.examples) {
      const wantedExamples = (['entra', 'fica_fora'] as const).flatMap((verdict) => parseExamples(input.examples![verdict]).map((e) => ({ ...e, verdict })));
      const rowsEx: Array<typeof icpExamples.$inferInsert> = [];
      for (const e of wantedExamples) {
        // Acha a empresa pelo CNPJ ou pelo nome; se não existir, cria.
        const [hit] = await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(e.cnpj ? eq(organizations.cnpj, e.cnpj) : sql`lower(${organizations.tradeName}) = lower(${e.name})`)
          .limit(1);
        const orgId = hit?.id ?? (await tx.insert(organizations).values({ cnpj: e.cnpj, tradeName: e.name }).returning({ id: organizations.id }))[0].id;
        if (!rowsEx.some((r) => r.organizationId === orgId)) rowsEx.push({ versionId, organizationId: orgId, verdict: e.verdict, reason: e.reason });
      }
      await tx.delete(icpExamples).where(eq(icpExamples.versionId, versionId));
      if (rowsEx.length) await tx.insert(icpExamples).values(rowsEx);
    }
    await tx.update(icpVersions).set({ grayArea: input.grayArea.trim() || null, contactsPerCompany: input.contactsPerCompany, reason: input.reason.trim() || v.reason }).where(eq(icpVersions.id, versionId));
  });
  revalidatePath(`/clientes/${v.accountId}`);
  return { ok: true };
}

/**
 * Aprovação do cliente: o rascunho vira vigente a partir do início de uso, e a
 * vigente anterior vira substituída. Parciais antigas continuam presas à versão delas.
 */
export async function approveIcp(versionId: number, input: { contactId: number; approvedOn: string; effectiveOn: string; evidenceUrl: string }): Promise<Result | { ok: true; warning: string }> {
  const { me, v } = await versionFor(versionId);
  if (!v) return { ok: false, error: 'Sem acesso a este ICP.' };
  if (v.status !== 'rascunho') return { ok: false, error: 'Esta versão já foi aprovada.' };
  if (!ISO.test(input.approvedOn) || !ISO.test(input.effectiveOn)) return { ok: false, error: 'Informe a data da aprovação e o início de uso.' };
  if (input.evidenceUrl && !/^https?:\/\//.test(input.evidenceUrl)) return { ok: false, error: 'O link da evidência precisa começar com http.' };
  const [contact] = await db.select({ id: accountContacts.contactId }).from(accountContacts).where(and(eq(accountContacts.accountId, v.accountId), eq(accountContacts.contactId, input.contactId)));
  if (!contact) return { ok: false, error: 'Escolha quem aprovou pelo cliente.' };
  const [criterion] = await db.select({ id: icpCriteria.id }).from(icpCriteria).where(eq(icpCriteria.versionId, versionId)).limit(1);
  if (!criterion) return { ok: false, error: 'O ICP está vazio. Preencha pelo menos um critério antes de aprovar.' };
  const approved = await db.transaction(async (tx) => {
    // Condição na própria escrita: duas aprovações ao mesmo tempo, só uma passa.
    const [row] = await tx
      .update(icpVersions)
      .set({ status: 'vigente', approvedByContactId: input.contactId, approvedOn: input.approvedOn, effectiveOn: input.effectiveOn, evidenceUrl: input.evidenceUrl.trim() || null })
      .where(and(eq(icpVersions.id, versionId), eq(icpVersions.status, 'rascunho')))
      .returning({ id: icpVersions.id });
    if (!row) return false;
    await tx.update(icpVersions).set({ status: 'substituida' }).where(and(eq(icpVersions.accountId, v.accountId), eq(icpVersions.status, 'vigente'), ne(icpVersions.id, versionId)));
    await tx.insert(auditLog).values({ entityType: 'conta', entityId: v.accountId, field: 'icp_aprovado', after: v.number as never, actorId: me.id });
    return true;
  });
  if (!approved) return { ok: false, error: 'Esta versão já foi aprovada.' };
  // A decisão da rotina marcada como "aprovação do ICP" se responde sozinha: a aprovação acabou de ser registrada.
  const asks = await db.execute<{ id: number }>(sql`
    select t.id from tasks t join projects p on p.id = t.project_id join statuses st on st.id = t.status_id join template_steps ts on ts.id = t.template_step_id
    where p.account_id = ${v.accountId} and ts.kind = 'decisao' and ts.icp_role = 'aprovar' and t.answer is null and st.category not in ('concluido', 'cancelado')`);
  const pending: string[] = [];
  for (const ask of asks) {
    const r = await answerDecision(ask.id, 'sim');
    if (!r.ok) pending.push(r.error);
  }
  revalidatePath(`/clientes/${v.accountId}`);
  // Aprovado, mas a decisão da rotina ficou aberta: quem aprovou precisa saber por quê.
  return pending.length ? { ok: true, warning: `ICP aprovado. A pergunta da rotina ficou aberta: ${pending[0].charAt(0).toLowerCase()}${pending[0].slice(1)}` } : { ok: true };
}

export async function discardIcpDraft(versionId: number): Promise<Result> {
  const { v } = await versionFor(versionId);
  if (!v) return { ok: false, error: 'Sem acesso a este ICP.' };
  if (v.status !== 'rascunho') return { ok: false, error: 'Só o rascunho pode ser descartado.' };
  await db.delete(icpVersions).where(and(eq(icpVersions.id, versionId), eq(icpVersions.status, 'rascunho')));
  revalidatePath(`/clientes/${v.accountId}`);
  return { ok: true };
}
