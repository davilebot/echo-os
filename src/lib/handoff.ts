import 'server-only';

import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';

import { db } from '@/db';
import { accounts, fichas, handoffs, notifications, organizations, people, roles, type Signer } from '@/db/schema';
import { getDocument, recentFinished } from './autentique';

/*
 * Passagem do Comercial automática: documento assinado no Autentique vira
 * cliente sugerido; a ficha cadastral do Tally completa o que o contrato não traz.
 */

/* =============================================================================
   Fichas do Tally
   ========================================================================== */

const UF: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
};
const fold = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

/** "São Paulo", "sp" ou "SP" viram "SP". */
export function ufOf(v: string | undefined): string {
  if (!v) return '';
  const f = fold(v);
  return f.length === 2 ? f.toUpperCase() : (UF[f] ?? '');
}

/** Perguntas do formulário da ficha, pelo título que o Tally usa. */
export const FICHA = {
  empresa: 'Informações da Empresa',
  cnpj: 'CNPJ',
  estado: 'Estado',
  cep: 'CEP',
  cidade: 'Cidade',
  endereco: 'Endereço',
  complemento: 'Complemento',
  representante: 'Informações Representante Legal',
  cpf: 'CPF',
  emailAssinatura: 'E-mail para assinatura',
  emailFinanceiro: 'Informações adicionais - Financeiro',
  analistaFinanceiro: 'Nome do Analista Financeiro',
  telefoneFinanceiro: 'Número Analista Financeiro',
  regraFaturamento: 'Possui regra de faturamento? Qual?',
  diaVencimento: 'Dia de vencimento para pagamento',
} as const;

/** Grava uma resposta da ficha. Repetir a mesma resposta não duplica. */
export async function saveFicha(submissionId: string, submittedAt: Date, answers: Record<string, string>): Promise<boolean> {
  const cnpj = digits(answers[FICHA.cnpj]);
  const email = answers[FICHA.emailAssinatura]?.trim().toLowerCase() || null;
  const rows = await db
    .insert(fichas)
    .values({ submissionId, submittedAt, cnpj: cnpj.length === 14 ? cnpj : null, signEmail: email, answers })
    .onConflictDoNothing()
    .returning({ id: fichas.id });
  return rows.length > 0;
}

/** CSV exportado do Tally (separado por vírgula, campos entre aspas). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export async function importFichasCsv(text: string): Promise<{ added: number; total: number }> {
  const [head, ...rows] = parseCsv(text);
  const col = (name: string) => head?.indexOf(name) ?? -1;
  const idCol = col('Submission ID');
  const atCol = col('Submitted at');
  if (idCol < 0 || atCol < 0) throw new Error('Este CSV não parece a exportação de respostas do Tally (faltam "Submission ID" e "Submitted at").');
  let added = 0;
  for (const r of rows) {
    const answers = Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]).filter(([h, v], i) => v && i !== idCol && i !== atCol && h !== 'Respondent ID'));
    const at = new Date(`${r[atCol].replace(' ', 'T')}Z`);
    if (r[idCol] && (await saveFicha(r[idCol], Number.isNaN(at.getTime()) ? new Date() : at, answers))) added++;
  }
  return { added, total: rows.length };
}

/* =============================================================================
   Documento assinado vira cliente sugerido
   ========================================================================== */

/**
 * Chamado pelo webhook e pela conferência. Lê o documento na API (nunca confia
 * no aviso) e cria a sugestão só quando todos os signatários, fora as
 * testemunhas, assinaram. Rodar de novo não duplica.
 */
export async function receiveDocument(documentId: string): Promise<'criado' | 'ja_existe' | 'incompleto'> {
  const [known] = await db.select({ id: handoffs.id }).from(handoffs).where(eq(handoffs.autentiqueDocumentId, documentId));
  if (known) return 'ja_existe';
  const doc = await getDocument(documentId);
  if (!doc.signedOn) return 'incompleto';
  const [row] = await db
    .insert(handoffs)
    .values({ autentiqueDocumentId: doc.id, title: doc.name.slice(0, 300), signedOn: doc.signedOn, signers: doc.people })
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
  financeEmail: string | null;
  financeName: string | null;
  financePhone: string | null;
  billingRule: string | null;
  address: string | null;
  client: Signer | null;
  fichaFound: boolean;
  existingAccount: { id: number; name: string } | null;
};

/** "EchoConnect - Trimestral Padrão - Kessler Dimer" vira "Kessler Dimer". */
export function nameFromTitle(title: string): string {
  const parts = title.replace(/\.(pdf|docx?)$/i, '').split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  return (parts.at(-1) ?? title).replace(/\s*\(\d+\)$/, '').replace(/^\[[^\]]*\]\s*/, '');
}

/** Junta o que o documento e a ficha sabem. Pura: recebe tudo pronto. */
export function prefill(h: { title: string; signers: Signer[] }, internalDomains: Set<string>, ficha: Record<string, string> | null, existing: { id: number; name: string } | null): Prefill {
  const outside = h.signers.filter((s) => !s.email || !internalDomains.has(s.email.split('@')[1] ?? ''));
  const client = outside[0] ?? null;
  const a = ficha ?? {};
  const day = Number(digits(a[FICHA.diaVencimento]).slice(0, 2));
  const cnpj = digits(a[FICHA.cnpj]) || outside.map((s) => s.cnpj).find((c) => c?.length === 14) || '';
  return {
    tradeName: existing?.name || a[FICHA.empresa] || client?.company || nameFromTitle(h.title),
    cnpj,
    city: a[FICHA.cidade] ?? '',
    uf: ufOf(a[FICHA.estado]),
    billingDay: day >= 1 && day <= 28 ? day : null,
    financeEmail: a[FICHA.emailFinanceiro]?.toLowerCase() || null,
    financeName: a[FICHA.analistaFinanceiro] || null,
    financePhone: a[FICHA.telefoneFinanceiro] || null,
    billingRule: a[FICHA.regraFaturamento] && !/^n[aã]o$/i.test(a[FICHA.regraFaturamento]) ? a[FICHA.regraFaturamento] : null,
    address: [a[FICHA.endereco], a[FICHA.complemento], a[FICHA.cep]].filter(Boolean).join(', ') || null,
    client,
    fichaFound: Boolean(ficha),
    existingAccount: existing,
  };
}

export type PendingHandoff = { id: number; documentId: string; title: string; signedOn: string; signers: Signer[]; prefill: Prefill };

export async function pendingHandoffs(): Promise<PendingHandoff[]> {
  const rows = await db.select().from(handoffs).where(eq(handoffs.status, 'pendente')).orderBy(desc(handoffs.signedOn), desc(handoffs.id));
  if (!rows.length) return [];
  const internal = new Set((await db.select({ email: people.email }).from(people)).map((p) => p.email.split('@')[1]?.toLowerCase()).filter((d): d is string => Boolean(d)));
  const emails = [...new Set(rows.flatMap((r) => r.signers.map((s) => s.email).filter((e): e is string => Boolean(e))))];
  const cnpjs = [...new Set(rows.flatMap((r) => r.signers.map((s) => s.cnpj).filter((c): c is string => c?.length === 14)))];
  const found = emails.length || cnpjs.length
    ? await db.select().from(fichas).where(or(emails.length ? inArray(fichas.signEmail, emails) : undefined, cnpjs.length ? inArray(fichas.cnpj, cnpjs) : undefined)).orderBy(desc(fichas.submittedAt))
    : [];
  const clients = await db.select({ id: accounts.id, name: organizations.tradeName, cnpj: organizations.cnpj }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(isNotNull(organizations.cnpj));
  return rows.map((r) => {
    const ficha = found.find((f) => r.signers.some((s) => (s.email && s.email === f.signEmail) || (s.cnpj && s.cnpj === f.cnpj))) ?? null;
    const draft = prefill(r, internal, ficha?.answers ?? null, null);
    const existing = draft.cnpj ? clients.find((c) => c.cnpj === draft.cnpj) ?? null : null;
    return { id: r.id, documentId: r.autentiqueDocumentId, title: r.title, signedOn: r.signedOn, signers: r.signers, prefill: existing ? { ...draft, existingAccount: { id: existing.id, name: existing.name } } : draft };
  });
}

export async function billingIssues() {
  return db
    .select({ id: handoffs.id, title: handoffs.title, error: handoffs.asaasError, accountId: handoffs.accountId })
    .from(handoffs)
    .where(and(eq(handoffs.status, 'publicado'), isNotNull(handoffs.asaasError)));
}
