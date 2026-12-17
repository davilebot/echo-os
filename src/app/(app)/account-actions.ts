'use server';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { UFS } from '@/lib/estados';
import { accountContacts, accounts, auditLog, contacts, contractChanges, handoffs, type ContactRole, contractItems, contracts, healthSignals, interactionParticipants, interactions, organizations, people, projects, services, taxonomyValues, type Billing } from '@/db/schema';
import { canSeeAccount } from '@/lib/access';
import { ensureBilling, ensureCustomer, type BillingType } from '@/lib/asaas';
import { searchDocuments, type AutentiqueDoc } from '@/lib/autentique';
import { prefill, reconcileDocuments } from '@/lib/handoff';
import { syncContractCharges } from '@/lib/finance';
import { todayISO } from '@/lib/format';
import { provisionItem } from '@/lib/routine-engine';
import { createTask } from './task-actions';
import { getMe } from '@/lib/session';

type Result = { ok: true } | { ok: false; error: string };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Novo cliente: empresa, conta e contrato de uma vez. Os serviços entram
 * depois, na aba Serviços e contrato, e é isso que dispara as rotinas.
 */
export type ContractInput = { startOn: string; endOn: string; autoRenew: boolean; billingDay: number | null; loyaltyMonths: number | null; adjustIndex: 'IPCA' | 'IGPM' | 'fixo' | 'nenhum' | null; adjustMonth: number | null; documentUrl: string };

function contractError(c: ContractInput): string | null {
  if (!ISO.test(c.startOn)) return 'Escolha a data de início do contrato.';
  if (c.endOn && (!ISO.test(c.endOn) || c.endOn <= c.startOn)) return 'O fim do contrato precisa ser depois do início.';
  if (c.billingDay !== null && (!Number.isInteger(c.billingDay) || c.billingDay < 1 || c.billingDay > 28)) return 'O dia de cobrança vai de 1 a 28.';
  if (c.loyaltyMonths !== null && (!Number.isInteger(c.loyaltyMonths) || c.loyaltyMonths < 0 || c.loyaltyMonths > 120)) return 'Fidelidade em meses, de 0 a 120.';
  if (c.adjustMonth !== null && (!Number.isInteger(c.adjustMonth) || c.adjustMonth < 1 || c.adjustMonth > 12)) return 'Mês do reajuste de 1 a 12.';
  if (c.documentUrl && !/^https?:\/\//.test(c.documentUrl)) return 'O link do contrato precisa começar com http.';
  return null;
}

const contractValues = (c: ContractInput) => ({ startOn: c.startOn, endOn: c.endOn || null, autoRenew: c.autoRenew, billingDay: c.billingDay, loyaltyMonths: c.loyaltyMonths, adjustIndex: c.adjustIndex, adjustMonth: c.adjustMonth, documentUrl: c.documentUrl.trim() || null });

/** Uma linha do contrato: o serviço, quanto custa, como cobra e quem cuida. */
export type ContractItemInput = { serviceId: number; amountCents: number; billing: Billing; ownerId: number | null };
const BILLINGS: Billing[] = ['mensal', 'contratacao', 'volume', 'sessao'];

export type ClientInput = { tradeName: string; cnpj: string; city: string; uf: string; segmentId: number | null; ownerId: number; contract: ContractInput; items: ContractItemInput[] };

export async function createClient(input: ClientInput): Promise<Result & { id?: number }> {
  const me = await getMe();
  if (me.role !== 'diretoria') return { ok: false, error: 'Por enquanto só a diretoria cadastra clientes.' };
  const r = await insertClient(me.id, input);
  if (!r.ok) return r;
  revalidatePath('/', 'layout');
  redirect(`/clientes/${r.accountId}?aba=servicos`);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Valida e grava empresa, conta, contrato e serviços, e dispara as rotinas.
 * `inside` roda na mesma transação (a publicação do cliente sugerido marca a
 * sugestão junto, para nunca criar o cliente duas vezes). Quem chama confere a
 * permissão; por isso não é exportada (tudo exportado aqui vira ação pública).
 */
async function insertClient(actorId: number, input: ClientInput, inside?: (tx: Tx, ids: { accountId: number; contractId: number }) => Promise<void>): Promise<{ ok: true; accountId: number; contractId: number } | { ok: false; error: string }> {
  const tradeName = input.tradeName.trim();
  if (!tradeName) return { ok: false, error: 'Dê o nome do cliente.' };
  const cnpj = input.cnpj.replace(/\D/g, '') || null;
  if (cnpj && cnpj.length !== 14) return { ok: false, error: 'O CNPJ precisa ter 14 números.' };
  const bad = contractError(input.contract);
  if (bad) return { ok: false, error: bad };
  const [owner] = await db.select({ id: people.id }).from(people).where(and(eq(people.id, input.ownerId), eq(people.active, true)));
  if (!owner) return { ok: false, error: 'Escolha quem é o dono da conta.' };
  if (!input.items.length) return { ok: false, error: 'Coloque pelo menos um serviço no contrato, com o valor.' };
  const serviceIds = input.items.map((i) => i.serviceId);
  if (new Set(serviceIds).size !== serviceIds.length) return { ok: false, error: 'O mesmo serviço apareceu duas vezes no contrato.' };
  const known = await db.select({ id: services.id }).from(services).where(and(inArray(services.id, serviceIds), eq(services.active, true)));
  if (known.length !== serviceIds.length) return { ok: false, error: 'Escolha o serviço de cada linha.' };
  for (const item of input.items) {
    if (!Number.isFinite(item.amountCents) || item.amountCents < 0) return { ok: false, error: 'Valor inválido. Use só números, como 1.500,00.' };
    if (!BILLINGS.includes(item.billing)) return { ok: false, error: 'Escolha como cada serviço é cobrado.' };
  }
  if (cnpj) {
    const [dup] = await db.select({ id: accounts.id }).from(organizations).leftJoin(accounts, eq(accounts.organizationId, organizations.id)).where(eq(organizations.cnpj, cnpj));
    if (dup) return { ok: false, error: dup.id ? 'Já existe um cliente com esse CNPJ.' : 'Essa empresa já existe na base (veio de uma entrega). Fale com o suporte para virar cliente.' };
  }

  const uf = input.uf.trim().toUpperCase() || null;
  if (uf && !UFS.some(([code]) => code === uf)) return { ok: false, error: 'Escolha o estado da lista.' };
  const id = await db.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values({ tradeName, cnpj, city: input.city.trim() || null, uf, segmentId: input.segmentId }).returning();
    const [account] = await tx.insert(accounts).values({ organizationId: org.id, ownerId: input.ownerId }).returning();
    const [contract] = await tx.insert(contracts).values({ accountId: account.id, title: `Contrato ${tradeName}`, signedOn: input.contract.startOn, ...contractValues(input.contract) }).returning();
    await tx.insert(auditLog).values({ entityType: 'contrato', entityId: contract.id, field: 'criado', after: tradeName as never, actorId });
    const items = await tx.insert(contractItems).values(input.items.map((i) => ({ contractId: contract.id, serviceId: i.serviceId, billing: i.billing, amountCents: i.amountCents, startOn: input.contract.startOn, phase: 'onboarding' as const }))).returning({ id: contractItems.id });
    await inside?.(tx, { accountId: account.id, contractId: contract.id });
    return { accountId: account.id, contractId: contract.id, itemIds: items.map((i) => i.id) };
  });
  // Cada serviço do contrato cria o projeto e dispara as rotinas de quem cuida.
  for (const [n, itemId] of id.itemIds.entries()) await provisionItem(db, itemId, actorId, input.items[n].ownerId ?? input.ownerId);
  return { ok: true, accountId: id.accountId, contractId: id.contractId };
}

const atOf = (iso: string) => (iso === todayISO() ? new Date() : new Date(`${iso}T12:00:00-03:00`));

/** Corrige uma conversa: só quem registrou, o dono da conta ou a diretoria. */
async function interactionGuard(id: number) {
  const me = await getMe();
  const [row] = await db.select({ accountId: interactions.accountId, createdById: interactions.createdById, ownerId: accounts.ownerId }).from(interactions).innerJoin(accounts, eq(accounts.id, interactions.accountId)).where(eq(interactions.id, id));
  if (!row || (me.role !== 'diretoria' && row.createdById !== me.id && row.ownerId !== me.id)) return null;
  return { me, accountId: row.accountId };
}

export async function updateInteraction(id: number, input: { typeId: number; at: string; title: string; summary: string; nextStep: string }): Promise<Result> {
  const g = await interactionGuard(id);
  if (!g) return { ok: false, error: 'Só quem registrou, o dono da conta ou a diretoria corrige a conversa.' };
  if (!input.title.trim()) return { ok: false, error: 'Dê um título para a conversa.' };
  if (!ISO.test(input.at)) return { ok: false, error: 'Escolha a data.' };
  await db.update(interactions).set({ typeId: input.typeId, at: atOf(input.at), title: input.title.trim(), summary: input.summary.trim() || null, nextStep: input.nextStep.trim() || null }).where(eq(interactions.id, id));
  revalidatePath(`/clientes/${g.accountId}`);
  return { ok: true };
}

export async function deleteInteraction(id: number): Promise<Result> {
  const g = await interactionGuard(id);
  if (!g) return { ok: false, error: 'Só quem registrou, o dono da conta ou a diretoria apaga a conversa.' };
  await db.delete(interactionParticipants).where(eq(interactionParticipants.interactionId, id));
  await db.delete(interactions).where(eq(interactions.id, id));
  await db.insert(auditLog).values({ entityType: 'conta', entityId: g.accountId, field: 'conversa_apagada', before: id as never, actorId: g.me.id });
  revalidatePath(`/clientes/${g.accountId}`);
  return { ok: true };
}

/** Registra uma conversa com o cliente. Conta como último contato. */
export async function logInteraction(input: { accountId: number; typeId: number; at: string; title: string; summary: string; nextStep: string; nextOn?: string }): Promise<Result> {
  const me = await getMe();
  if (!(await canSeeAccount(me, input.accountId))) return { ok: false, error: 'Sem acesso a este cliente.' };
  if (!input.title.trim()) return { ok: false, error: 'Dê um título para a conversa.' };
  if (!ISO.test(input.at)) return { ok: false, error: 'Escolha a data.' };
  const [type] = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, input.typeId), eq(taxonomyValues.taxonomy, 'tipo_interacao')));
  if (!type) return { ok: false, error: 'Escolha o tipo da conversa.' };
  if (input.nextOn && (!ISO.test(input.nextOn) || !input.nextStep.trim())) return { ok: false, error: 'Para virar tarefa, o próximo passo precisa de texto e data.' };
  await db.insert(interactions).values({ accountId: input.accountId, typeId: input.typeId, at: input.at === todayISO() ? new Date() : new Date(`${input.at}T12:00:00-03:00`), title: input.title.trim(), summary: input.summary.trim() || null, nextStep: input.nextStep.trim() || null, createdById: me.id });
  if (input.nextOn) {
    // O próximo passo com data vira tarefa de quem registrou, no serviço que essa pessoa cuida (ou no primeiro).
    const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.accountId, input.accountId)).orderBy(sql`${projects.ownerId} = ${me.id} desc`, projects.id).limit(1);
    if (project) {
      const r = await createTask({ projectId: project.id, title: input.nextStep.trim(), due: input.nextOn, forMe: true });
      if (!r.ok) return r;
    }
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Sinal de saúde manual: atenção ou risco, com motivo. Fica aberto até alguém resolver. */
export async function raiseSignal(input: { accountId: number; level: 'atencao' | 'risco'; reasonId: number; note: string }): Promise<Result> {
  const me = await getMe();
  if (!(await canSeeAccount(me, input.accountId))) return { ok: false, error: 'Sem acesso a este cliente.' };
  const [reason] = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, input.reasonId), eq(taxonomyValues.taxonomy, 'motivo_saude')));
  if (!reason) return { ok: false, error: 'Escolha o motivo.' };
  await db.insert(healthSignals).values({ accountId: input.accountId, level: input.level, reasonId: input.reasonId, note: input.note.trim() || null, authorId: me.id });
  await db.insert(auditLog).values({ entityType: 'conta', entityId: input.accountId, field: 'sinal_saude', after: input.level as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function resolveSignal(signalId: number): Promise<Result> {
  const me = await getMe();
  const [signal] = await db.select().from(healthSignals).where(and(eq(healthSignals.id, signalId), isNull(healthSignals.resolvedAt)));
  if (!signal) return { ok: true };
  if (!(await canSeeAccount(me, signal.accountId))) return { ok: false, error: 'Sem acesso a este cliente.' };
  await db.update(healthSignals).set({ resolvedAt: new Date() }).where(eq(healthSignals.id, signalId));
  await db.insert(auditLog).values({ entityType: 'conta', entityId: signal.accountId, field: 'sinal_resolvido', before: signal.level as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

/**
 * Edita o contrato. Pausar ou encerrar fica no histórico do contrato e tira o
 * contrato das cobranças futuras do financeiro (que só gera para contrato ativo).
 */
export async function updateContract(contractId: number, input: ContractInput & { status: 'ativo' | 'pausado' | 'encerrado'; reasonId?: number | null }): Promise<Result> {
  const me = await getMe();
  const [contract] = await db.select().from(contracts).where(eq(contracts.id, contractId));
  if (!contract) return { ok: false, error: 'Contrato não encontrado.' };
  const [account] = await db.select({ ownerId: accounts.ownerId }).from(accounts).where(eq(accounts.id, contract.accountId));
  if (me.role !== 'diretoria' && account?.ownerId !== me.id) return { ok: false, error: 'Só a diretoria ou o dono da conta mexe no contrato.' };
  const bad = contractError(input);
  if (bad) return { ok: false, error: bad };
  // Encerrar pede o motivo, da lista Motivos de encerramento.
  const reasonId = input.status === 'encerrado' && contract.status !== 'encerrado' ? (input.reasonId ?? null) : null;
  if (input.status === 'encerrado' && contract.status !== 'encerrado') {
    const [ok] = reasonId ? await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, reasonId), eq(taxonomyValues.taxonomy, 'motivo_encerramento'))) : [];
    if (!ok) return { ok: false, error: 'Diga por que o contrato foi encerrado.' };
  }
  const today = todayISO();
  await db.update(contracts).set({ ...contractValues(input), status: input.status, closedOn: input.status === 'encerrado' ? contract.closedOn ?? today : null }).where(eq(contracts.id, contractId));
  if (input.status !== contract.status) {
    const kind = input.status === 'pausado' ? 'pausa' : input.status === 'encerrado' ? 'encerramento' : 'retomada';
    await db.insert(contractChanges).values({ contractId, kind, effectiveOn: today, reasonId: kind === 'encerramento' ? reasonId : null, authorId: me.id });
  }
  await syncContractCharges(me.id);
  await db.insert(auditLog).values({ entityType: 'contrato', entityId: contractId, field: 'editado', before: contract.status as never, after: input.status as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

/**
 * Renova o contrato por mais N meses a partir do fim atual. Fica no histórico
 * do contrato como renovação; as cobranças dos meses novos nascem sozinhas.
 */
export async function renewContract(contractId: number, input: { months: number; note: string }): Promise<Result> {
  const me = await getMe();
  const [contract] = await db.select().from(contracts).where(eq(contracts.id, contractId));
  if (!contract) return { ok: false, error: 'Contrato não encontrado.' };
  const [account] = await db.select({ ownerId: accounts.ownerId }).from(accounts).where(eq(accounts.id, contract.accountId));
  if (me.role !== 'diretoria' && account?.ownerId !== me.id) return { ok: false, error: 'Só a diretoria ou o dono da conta mexe no contrato.' };
  if (!contract.endOn) return { ok: false, error: 'Este contrato não tem data de fim: não há o que renovar.' };
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 60) return { ok: false, error: 'Renove por 1 a 60 meses.' };
  const [y, m, d] = contract.endOn.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + input.months + 1, 0)).getUTCDate();
  const endOn = new Date(Date.UTC(y, m - 1 + input.months, Math.min(d, last))).toISOString().slice(0, 10);
  await db.update(contracts).set({ endOn, status: 'ativo', closedOn: null }).where(eq(contracts.id, contractId));
  await db.insert(contractChanges).values({ contractId, kind: 'renovacao', effectiveOn: contract.endOn, note: input.note.trim() || `Renovado por ${input.months} meses, até ${endOn.split('-').reverse().join('/')}.`, authorId: me.id });
  await syncContractCharges(me.id);
  await db.insert(auditLog).values({ entityType: 'contrato', entityId: contractId, field: 'renovado', before: contract.endOn as never, after: endOn as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Busca contratos no Autentique para ligar ao contrato do cliente. */
export async function searchAutentique(text: string): Promise<{ ok: true; docs: AutentiqueDoc[] } | { ok: false; error: string }> {
  await getMe();
  try {
    return { ok: true, docs: await searchDocuments(String(text).slice(0, 120)) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível buscar no Autentique.' };
  }
}

/* =============================================================================
   Cliente sugerido (contrato assinado no Autentique)
   ========================================================================== */

export type BillingChoice = { create: boolean; billingType: BillingType; firstDueOn: string; email: string };
const BILLING_TYPES: BillingType[] = ['BOLETO', 'PIX', 'CREDIT_CARD', 'UNDEFINED'];

async function board() {
  const me = await getMe();
  if (me.role !== 'diretoria') throw new Error('Só a diretoria aprova clientes sugeridos.');
  return me;
}

/** Cria no Asaas o cliente e a cobrança do contrato publicado. Falha fica registrada para tentar de novo. */
async function billInAsaas(handoffId: number): Promise<string | null> {
  const [h] = await db.select().from(handoffs).where(eq(handoffs.id, handoffId));
  if (!h?.accountId || !h.contractId || !h.billing) return null;
  try {
    const [c] = await db
      .select({ name: organizations.tradeName, cnpj: organizations.cnpj, endOn: contracts.endOn, title: contracts.title })
      .from(contracts).innerJoin(accounts, eq(accounts.id, contracts.accountId)).innerJoin(organizations, eq(organizations.id, accounts.organizationId))
      .where(eq(contracts.id, h.contractId));
    if (!c.cnpj) throw new Error('O cliente precisa de CNPJ para ser criado no Asaas.');
    const items = await db.select({ billing: contractItems.billing, amountCents: contractItems.amountCents }).from(contractItems).where(eq(contractItems.contractId, h.contractId));
    const sum = (b: Billing) => items.filter((i) => i.billing === b).reduce((s, i) => s + i.amountCents, 0);
    const customerId = await ensureCustomer({ accountId: h.accountId, name: c.name, cnpj: c.cnpj, email: h.billing.email });
    await ensureBilling({ contractId: h.contractId, customerId, billingType: h.billing.billingType, monthlyCents: sum('mensal'), onceCents: sum('contratacao'), firstDueOn: h.billing.firstDueOn, endOn: c.endOn, description: c.title });
    await db.update(handoffs).set({ asaasError: null }).where(eq(handoffs.id, handoffId));
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'O Asaas não respondeu.';
    await db.update(handoffs).set({ asaasError: msg.slice(0, 500) }).where(eq(handoffs.id, handoffId));
    return msg;
  }
}

/**
 * Publica o cliente sugerido: cria cliente, contrato e rotinas como no cadastro
 * de hoje, liga o PDF e os contatos, e cria a cobrança no Asaas.
 */
export async function publishHandoff(handoffId: number, input: ClientInput, billing: BillingChoice): Promise<{ ok: true; accountId: number; asaasError: string | null } | { ok: false; error: string }> {
  try {
    const me = await board();
    if (billing.create && (!BILLING_TYPES.includes(billing.billingType) || !ISO.test(billing.firstDueOn))) return { ok: false, error: 'Escolha a forma de pagamento e o primeiro vencimento.' };
    if (billing.create && input.cnpj.replace(/\D/g, '').length !== 14) return { ok: false, error: 'Para cobrar no Asaas, o cliente precisa de CNPJ.' };
    const [h] = await db.select().from(handoffs).where(eq(handoffs.id, handoffId));
    if (!h || h.status !== 'pendente') return { ok: false, error: 'Esta sugestão já foi publicada ou descartada.' };
    const email = billing.email.trim().toLowerCase() || null;
    const internal = new Set((await db.select({ email: people.email }).from(people)).map((p) => p.email.split('@')[1]?.toLowerCase()).filter((d): d is string => Boolean(d)));
    const facts = prefill(h, internal, null);
    const r = await insertClient(me.id, input, async (tx, ids) => {
      const claimed = await tx
        .update(handoffs)
        .set({ status: 'publicado', accountId: ids.accountId, contractId: ids.contractId, decidedById: me.id, decidedAt: new Date(), billing: billing.create ? { billingType: billing.billingType, firstDueOn: billing.firstDueOn, email } : null })
        .where(and(eq(handoffs.id, handoffId), eq(handoffs.status, 'pendente')))
        .returning({ id: handoffs.id });
      // Dois cliques ao mesmo tempo: o segundo desfaz o próprio cadastro.
      if (!claimed.length) throw new Error('Esta sugestão já foi publicada.');
      await tx.update(contracts).set({ signedOn: h.signedOn }).where(eq(contracts.id, ids.contractId));
      const newContacts = [
        ...(facts.client ? [{ name: facts.client.name, email: facts.client.email, phone: null, title: 'Representante legal', roles: ['decisor'] as ContactRole[] }] : []),
        ...(email || facts.financeName ? [{ name: facts.financeName ?? 'Financeiro', email, phone: facts.financePhone, title: 'Financeiro', roles: ['financeiro'] as ContactRole[] }] : []),
      ];
      const [org] = await tx.select({ id: accounts.organizationId }).from(accounts).where(eq(accounts.id, ids.accountId));
      for (const [n, p] of newContacts.entries()) {
        const [c] = await tx.insert(contacts).values({ organizationId: org.id, name: p.name, title: p.title, email: p.email, phone: p.phone }).returning({ id: contacts.id });
        await tx.insert(accountContacts).values({ accountId: ids.accountId, contactId: c.id, roles: p.roles, primary: n === 0 });
      }
    });
    if (!r.ok) return r;
    const asaasError = billing.create ? await billInAsaas(handoffId) : null;
    revalidatePath('/', 'layout');
    return { ok: true, accountId: r.accountId, asaasError };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível publicar.' };
  }
}

export async function retryHandoffBilling(handoffId: number): Promise<Result> {
  try {
    await board();
    const error = await billInAsaas(handoffId);
    revalidatePath('/clientes');
    return error ? { ok: false, error } : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível tentar de novo.' };
  }
}

export async function discardHandoff(handoffId: number): Promise<Result> {
  try {
    const me = await board();
    await db.update(handoffs).set({ status: 'descartado', decidedById: me.id, decidedAt: new Date() }).where(and(eq(handoffs.id, handoffId), eq(handoffs.status, 'pendente')));
    revalidatePath('/clientes');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível descartar.' };
  }
}

/** Botão "Buscar contratos assinados": a mesma conferência que cobre webhook perdido. */
export async function reconcileHandoffs(): Promise<{ ok: true; created: number } | { ok: false; error: string }> {
  try {
    await board();
    const created = await reconcileDocuments();
    revalidatePath('/clientes');
    return { ok: true, created };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível buscar no Autentique.' };
  }
}
