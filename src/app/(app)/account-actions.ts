'use server';

import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { accountContacts, accounts, auditLog, contacts, contractChanges, contractItems, contracts, healthSignals, interactions, organizations, people, services, taxonomyValues, type Billing, type ContactRole } from '@/db/schema';
import { canSeeAccount } from '@/lib/access';
import { syncContractCharges } from '@/lib/finance';
import { todayISO } from '@/lib/format';
import { provisionItem } from '@/lib/routine-engine';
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

export async function createClient(input: { tradeName: string; cnpj: string; city: string; uf: string; segmentId: number | null; ownerId: number; contract: ContractInput; items: ContractItemInput[] }): Promise<Result & { id?: number }> {
  const me = await getMe();
  if (me.role !== 'diretoria') return { ok: false, error: 'Por enquanto só a diretoria cadastra clientes.' };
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

  const id = await db.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values({ tradeName, cnpj, city: input.city.trim() || null, uf: input.uf.trim().toUpperCase().slice(0, 2) || null, segmentId: input.segmentId }).returning();
    const [account] = await tx.insert(accounts).values({ organizationId: org.id, ownerId: input.ownerId }).returning();
    const [contract] = await tx.insert(contracts).values({ accountId: account.id, title: `Contrato ${tradeName}`, signedOn: input.contract.startOn, ...contractValues(input.contract) }).returning();
    await tx.insert(auditLog).values({ entityType: 'contrato', entityId: contract.id, field: 'criado', after: tradeName as never, actorId: me.id });
    const items = await tx.insert(contractItems).values(input.items.map((i) => ({ contractId: contract.id, serviceId: i.serviceId, billing: i.billing, amountCents: i.amountCents, startOn: input.contract.startOn, phase: 'onboarding' as const }))).returning({ id: contractItems.id });
    return { accountId: account.id, itemIds: items.map((i) => i.id) };
  });
  // Cada serviço do contrato cria o projeto e dispara as rotinas de quem cuida.
  for (const [n, itemId] of id.itemIds.entries()) await provisionItem(db, itemId, me.id, input.items[n].ownerId ?? input.ownerId);
  revalidatePath('/', 'layout');
  redirect(`/clientes/${id.accountId}?aba=servicos`);
}

/** Dados da empresa e dono da conta: o que se corrige depois do cadastro. Diretoria ou o dono da conta. */
export async function updateClient(accountId: number, input: { tradeName: string; cnpj: string; city: string; uf: string; segmentId: number | null; ownerId: number }): Promise<Result> {
  const me = await getMe();
  const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (!account || !(await canSeeAccount(me, accountId))) return { ok: false, error: 'Cliente não encontrado.' };
  if (me.role !== 'diretoria' && account.ownerId !== me.id) return { ok: false, error: 'Só a diretoria ou o dono da conta mudam esses dados.' };
  const tradeName = input.tradeName.trim();
  if (!tradeName) return { ok: false, error: 'Dê o nome do cliente.' };
  const cnpj = input.cnpj.replace(/\D/g, '') || null;
  if (cnpj && cnpj.length !== 14) return { ok: false, error: 'O CNPJ precisa ter 14 números.' };
  if (cnpj) {
    const [dup] = await db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.cnpj, cnpj), ne(organizations.id, account.organizationId)));
    if (dup) return { ok: false, error: 'Já existe outra empresa com esse CNPJ.' };
  }
  if (input.segmentId) {
    const [seg] = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, input.segmentId), eq(taxonomyValues.taxonomy, 'segmento')));
    if (!seg) return { ok: false, error: 'Escolha um segmento da lista.' };
  }
  const [owner] = await db.select({ id: people.id }).from(people).where(and(eq(people.id, input.ownerId), eq(people.active, true)));
  if (!owner) return { ok: false, error: 'Escolha quem é o dono da conta.' };
  await db.update(organizations).set({ tradeName, cnpj, city: input.city.trim() || null, uf: input.uf.trim().toUpperCase().slice(0, 2) || null, segmentId: input.segmentId }).where(eq(organizations.id, account.organizationId));
  if (owner.id !== account.ownerId) {
    await db.update(accounts).set({ ownerId: owner.id }).where(eq(accounts.id, accountId));
    await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: 'ownerId', before: account.ownerId as never, after: owner.id as never, actorId: me.id });
  }
  await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: 'dados', after: tradeName as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

const CONTACT_ROLES: ContactRole[] = ['decisor', 'operacional', 'financeiro', 'aprovador_icp'];

/** Pessoa do lado do cliente: quem decide, quem opera, quem paga, quem aprova o ICP. */
export async function addContact(accountId: number, input: { name: string; title: string; email: string; phone: string; roles: string[] }): Promise<Result> {
  const me = await getMe();
  const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (!account || !(await canSeeAccount(me, accountId))) return { ok: false, error: 'Cliente não encontrado.' };
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'Dê o nome da pessoa.' };
  const email = input.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'O e-mail parece incompleto.' };
  const roles = input.roles.filter((r): r is ContactRole => CONTACT_ROLES.includes(r as ContactRole));
  await db.transaction(async (tx) => {
    const [contact] = await tx.insert(contacts).values({ organizationId: account.organizationId, name, title: input.title.trim() || null, email: email || null, phone: input.phone.trim() || null }).returning({ id: contacts.id });
    const [first] = await tx.select({ id: accountContacts.id }).from(accountContacts).where(eq(accountContacts.accountId, accountId)).limit(1);
    await tx.insert(accountContacts).values({ accountId, contactId: contact.id, roles, primary: !first });
  });
  revalidatePath(`/clientes/${accountId}`);
  return { ok: true };
}

/** Registra uma conversa com o cliente. Conta como último contato. */
export async function logInteraction(input: { accountId: number; typeId: number; at: string; title: string; summary: string; nextStep: string }): Promise<Result> {
  const me = await getMe();
  if (!(await canSeeAccount(me, input.accountId))) return { ok: false, error: 'Sem acesso a este cliente.' };
  if (!input.title.trim()) return { ok: false, error: 'Dê um título para a conversa.' };
  if (!ISO.test(input.at)) return { ok: false, error: 'Escolha a data.' };
  const [type] = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, input.typeId), eq(taxonomyValues.taxonomy, 'tipo_interacao')));
  if (!type) return { ok: false, error: 'Escolha o tipo da conversa.' };
  await db.insert(interactions).values({ accountId: input.accountId, typeId: input.typeId, at: input.at === todayISO() ? new Date() : new Date(`${input.at}T12:00:00-03:00`), title: input.title.trim(), summary: input.summary.trim() || null, nextStep: input.nextStep.trim() || null, createdById: me.id });
  revalidatePath(`/clientes/${input.accountId}`);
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
export async function updateContract(contractId: number, input: ContractInput & { status: 'ativo' | 'pausado' | 'encerrado' }): Promise<Result> {
  const me = await getMe();
  const [contract] = await db.select().from(contracts).where(eq(contracts.id, contractId));
  if (!contract) return { ok: false, error: 'Contrato não encontrado.' };
  const [account] = await db.select({ ownerId: accounts.ownerId }).from(accounts).where(eq(accounts.id, contract.accountId));
  if (me.role !== 'diretoria' && account?.ownerId !== me.id) return { ok: false, error: 'Só a diretoria ou o dono da conta mexe no contrato.' };
  const bad = contractError(input);
  if (bad) return { ok: false, error: bad };
  const today = todayISO();
  await db.update(contracts).set({ ...contractValues(input), status: input.status, closedOn: input.status === 'encerrado' ? contract.closedOn ?? today : null }).where(eq(contracts.id, contractId));
  if (input.status !== contract.status) {
    const kind = input.status === 'pausado' ? 'pausa' : input.status === 'encerrado' ? 'encerramento' : 'retomada';
    await db.insert(contractChanges).values({ contractId, kind, effectiveOn: today, authorId: me.id });
  }
  await syncContractCharges(me.id);
  await db.insert(auditLog).values({ entityType: 'contrato', entityId: contractId, field: 'editado', before: contract.status as never, after: input.status as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}
