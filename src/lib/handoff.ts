import 'server-only';

import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';

import { db } from '@/db';
import { accounts, handoffs, notifications, organizations, people, roles, type Signer } from '@/db/schema';
import { documentFile, fetchPdf, getDocument, recentFinished, type SignedDoc } from './autentique';
import { pdfText, readContractText, type ContractFacts } from './contract-pdf';

/*
 * Passagem do Comercial automática: documento assinado no Autentique vira
 * cliente sugerido, já com o que dá para ler do PDF do contrato.
 */

/* =============================================================================
   Documento assinado vira cliente sugerido
   ========================================================================== */

/** Campos do contrato lidos do PDF assinado. PDF que não abre não impede a sugestão. */
async function readPdf(doc: SignedDoc): Promise<ContractFacts | null> {
  try {
    const pdf = doc.signedUrl ? await fetchPdf(doc.signedUrl) : (await documentFile(doc.id)).pdf;
    return readContractText(await pdfText(new Uint8Array(await pdf.arrayBuffer())));
  } catch {
    return null;
  }
}

/**
 * Chamado pelo webhook (com o documento que veio no aviso) e pela conferência
 * (só o id, relido na API). Cria a sugestão só quando todos os signatários,
 * fora as testemunhas, assinaram. Rodar de novo não duplica.
 */
export async function receiveDocument(input: string | SignedDoc): Promise<'criado' | 'ja_existe' | 'incompleto'> {
  const documentId = typeof input === 'string' ? input : input.id;
  const [known] = await db.select({ id: handoffs.id }).from(handoffs).where(eq(handoffs.autentiqueDocumentId, documentId));
  if (known) return 'ja_existe';
  const doc = typeof input === 'string' ? await getDocument(input) : input;
  if (!doc.signedOn) return 'incompleto';
  const extracted = await readPdf(doc);
  const [row] = await db
    .insert(handoffs)
    .values({ autentiqueDocumentId: doc.id, title: doc.name.slice(0, 300), signedOn: doc.signedOn, signers: doc.people, extracted, signedUrl: doc.signedUrl })
    .onConflictDoNothing()
    .returning({ id: handoffs.id });
  if (!row) return 'ja_existe';
  const board = await db.select({ id: people.id }).from(people).innerJoin(roles, eq(roles.id, people.roleId)).where(and(eq(roles.key, 'diretoria'), eq(people.active, true)));
  if (board.length) {
    await db.insert(notifications).values(board.map((p) => ({ personId: p.id, event: 'contrato_assinado' as const, entityType: 'contrato' as const, entityId: row.id, title: `Contrato assinado: ${doc.name}. Revise para criar o cliente.`.slice(0, 300) })));
  }
  return 'criado';
}

/** Conferência: os documentos concluídos mais recentes que o webhook possa ter perdido. */
export async function reconcileDocuments(): Promise<number> {
  const ids = await recentFinished();
  const known = new Set(ids.length ? (await db.select({ id: handoffs.autentiqueDocumentId }).from(handoffs).where(inArray(handoffs.autentiqueDocumentId, ids))).map((r) => r.id) : []);
  let created = 0;
  for (const id of ids.filter((i) => !known.has(i))) if ((await receiveDocument(id)) === 'criado') created++;
  return created;
}

/* =============================================================================
   O que a tela de aprovação mostra
   ========================================================================== */

export type Prefill = {
  tradeName: string;
  cnpj: string;
  city: string;
  uf: string;
  billingDay: number | null;
  firstDueOn: string | null;
  monthlyCents: number | null;
  months: number | null;
  autoRenew: boolean;
  adjustIndex: 'IPCA' | 'IGPM' | null;
  leadsPerMonth: number | null;
  financeEmail: string | null;
  financeName: string | null;
  financePhone: string | null;
  address: string | null;
  client: { name: string; email: string | null } | null;
  fromPdf: boolean;
  existingAccount: { id: number; name: string } | null;
};

/** "EchoConnect - Trimestral Padrão - Kessler Dimer" vira "Kessler Dimer". */
export function nameFromTitle(title: string): string {
  const parts = title.replace(/\.(pdf|docx?)$/i, '').split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  return (parts.at(-1) ?? title).replace(/\s*\(\d+\)$/, '').replace(/^\[[^\]]*\]\s*/, '');
}

/** Junta o que o documento e o PDF sabem. Pura: recebe tudo pronto. */
export function prefill(h: { title: string; signers: Signer[]; extracted: ContractFacts | null }, internalDomains: Set<string>, existing: { id: number; name: string } | null): Prefill {
  const f = h.extracted;
  const outside = h.signers.find((s) => !s.email || !internalDomains.has(s.email.split('@')[1] ?? '')) ?? null;
  const cnpj = f?.cnpj ?? h.signers.map((s) => s.cnpj).find((c) => c?.length === 14) ?? '';
  return {
    tradeName: existing?.name || nameFromTitle(h.title) || f?.legalName || '',
    cnpj,
    city: f?.city ?? '',
    uf: f?.uf ?? '',
    billingDay: f?.billingDay ?? null,
    firstDueOn: f?.firstDueOn ?? null,
    monthlyCents: f?.monthlyCents ?? null,
    months: f?.months ?? null,
    autoRenew: f?.autoRenew ?? false,
    adjustIndex: f?.adjustIndex ?? null,
    leadsPerMonth: f?.leadsPerMonth ?? null,
    financeEmail: f?.invoiceEmail ?? f?.email ?? outside?.email ?? null,
    financeName: f?.financeName ?? null,
    financePhone: f?.financePhone ?? null,
    address: f?.address ?? null,
    client: f?.representative ? { name: f.representative, email: f.email } : outside ? { name: outside.name, email: outside.email } : null,
    fromPdf: Boolean(f?.cnpj || f?.monthlyCents),
    existingAccount: existing,
  };
}

export type PendingHandoff = { id: number; documentId: string; title: string; signedOn: string; prefill: Prefill };

export async function pendingHandoffs(): Promise<PendingHandoff[]> {
  const rows = await db.select().from(handoffs).where(eq(handoffs.status, 'pendente')).orderBy(desc(handoffs.signedOn), desc(handoffs.id));
  if (!rows.length) return [];
  const internal = new Set((await db.select({ email: people.email }).from(people)).map((p) => p.email.split('@')[1]?.toLowerCase()).filter((d): d is string => Boolean(d)));
  const clients = await db.select({ id: accounts.id, name: organizations.tradeName, cnpj: organizations.cnpj }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(isNotNull(organizations.cnpj));
  return rows.map((r) => {
    const draft = prefill(r, internal, null);
    const existing = draft.cnpj ? clients.find((c) => c.cnpj === draft.cnpj) ?? null : null;
    return { id: r.id, documentId: r.autentiqueDocumentId, title: r.title, signedOn: r.signedOn, prefill: existing ? { ...draft, existingAccount: { id: existing.id, name: existing.name } } : draft };
  });
}

export async function billingIssues() {
  return db
    .select({ id: handoffs.id, title: handoffs.title, error: handoffs.asaasError, accountId: handoffs.accountId })
    .from(handoffs)
    .where(and(eq(handoffs.status, 'publicado'), isNotNull(handoffs.asaasError)));
}
