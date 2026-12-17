'use server';

import { and, eq, inArray, ne } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { accountContacts, accounts, auditLog, contacts, organizations, people, recordValues, taxonomies, taxonomyValues, type ContactRole } from '@/db/schema';
import { canEditAccount } from '@/lib/access';
import { UFS } from '@/lib/estados';
import { findValue } from '@/lib/lists';
import { getMe } from '@/lib/session';

type Result = { ok: true } | { ok: false; error: string };

const text = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim() || null;
/** Link digitado sem protocolo ganha https://, para abrir direto. */
const link = (v: string) => {
  const t = text(v);
  return t && !/^https?:\/\//i.test(t) ? `https://${t}` : t;
};
const ROLES: ContactRole[] = ['decisor', 'operacional', 'financeiro', 'aprovador_icp'];

/** Confere que cada id escolhido é um valor ativo da lista certa. Valor inativo já gravado continua valendo. */
async function checkValues(picks: Array<{ taxonomy: string; id: number | null; current?: number | null }>) {
  const ids = picks.map((p) => p.id).filter((id): id is number => !!id);
  if (!ids.length) return null;
  const rows = await db.select({ id: taxonomyValues.id, taxonomy: taxonomyValues.taxonomy, active: taxonomyValues.active }).from(taxonomyValues).where(inArray(taxonomyValues.id, ids));
  for (const p of picks) {
    if (!p.id) continue;
    const row = rows.find((r) => r.id === p.id);
    if (!row || row.taxonomy !== p.taxonomy || (!row.active && row.id !== p.current)) return 'Um dos valores escolhidos não existe mais na lista. Recarregue a página.';
  }
  return null;
}

/** Salva o valor de cada lista criada em Ajustes para a empresa ou o contato. */
async function saveCustom(entity: 'empresa' | 'contato', entityId: number, custom: Record<string, number | null>) {
  const keys = Object.keys(custom);
  if (!keys.length) return null;
  const lists = await db.select({ key: taxonomies.key }).from(taxonomies).where(and(inArray(taxonomies.key, keys), eq(taxonomies.appliesTo, entity)));
  if (lists.length !== keys.length) return 'Uma das listas mudou enquanto você editava. Recarregue a página.';
  const current = await db.select().from(recordValues).where(and(eq(recordValues.entity, entity), eq(recordValues.entityId, entityId)));
  const bad = await checkValues(keys.map((k) => ({ taxonomy: k, id: custom[k], current: current.find((c) => c.taxonomy === k)?.valueId })));
  if (bad) return bad;
  await db.transaction(async (tx) => {
    for (const key of keys) {
      const id = custom[key];
      if (!id) await tx.delete(recordValues).where(and(eq(recordValues.entity, entity), eq(recordValues.entityId, entityId), eq(recordValues.taxonomy, key)));
      else await tx.insert(recordValues).values({ entity, entityId, taxonomy: key, valueId: id }).onConflictDoUpdate({ target: [recordValues.entity, recordValues.entityId, recordValues.taxonomy], set: { valueId: id } });
    }
  });
  return null;
}

async function accountOrg(accountId: number) {
  const me = await getMe();
  if (!(await canEditAccount(me, accountId))) return { me, org: null };
  const [row] = await db.select({ org: organizations }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(eq(accounts.id, accountId));
  return { me, org: row?.org ?? null };
}

export type CompanyInput = {
  tradeName: string;
  legalName: string;
  cnpj: string;
  city: string;
  uf: string;
  site: string;
  linkedin: string;
  segmentId: number | null;
  sizeId: number | null;
  originId: number | null;
  /** Gestor da conta. Só a diretoria ou o gestor atual trocam. */
  ownerId?: number | null;
  custom: Record<string, number | null>;
};

/** Dados da empresa do cliente, editáveis a qualquer momento por quem cuida da conta. */
export async function updateCompany(accountId: number, input: CompanyInput): Promise<Result> {
  const { me, org } = await accountOrg(accountId);
  if (!org) return { ok: false, error: 'Sem acesso a este cliente.' };
  const tradeName = text(input.tradeName);
  if (!tradeName) return { ok: false, error: 'O nome do cliente não pode ficar vazio.' };
  const cnpj = input.cnpj.replace(/\D/g, '') || null;
  if (cnpj && cnpj.length !== 14) return { ok: false, error: 'O CNPJ precisa ter 14 números.' };
  if (cnpj) {
    const [dup] = await db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.cnpj, cnpj), ne(organizations.id, org.id)));
    if (dup) return { ok: false, error: 'Outra empresa da base já tem esse CNPJ.' };
  }
  const uf = text(input.uf)?.toUpperCase() ?? null;
  if (uf && !UFS.some(([code]) => code === uf)) return { ok: false, error: 'Escolha o estado da lista.' };
  const [account] = await db.select({ originId: accounts.originId, ownerId: accounts.ownerId }).from(accounts).where(eq(accounts.id, accountId));
  let ownerId = account?.ownerId;
  if (input.ownerId && input.ownerId !== account?.ownerId) {
    if (me.role !== 'diretoria' && account?.ownerId !== me.id) return { ok: false, error: 'Só a diretoria ou o gestor atual trocam o gestor da conta.' };
    const [owner] = await db.select({ id: people.id }).from(people).where(and(eq(people.id, input.ownerId), eq(people.active, true)));
    if (!owner) return { ok: false, error: 'Escolha alguém ativo da equipe como gestor.' };
    ownerId = owner.id;
  }
  const bad = await checkValues([
    { taxonomy: 'segmento', id: input.segmentId, current: org.segmentId },
    { taxonomy: 'porte', id: input.sizeId, current: org.sizeId },
    { taxonomy: 'origem_conta', id: input.originId, current: account?.originId },
  ]);
  if (bad) return { ok: false, error: bad };
  const customError = await saveCustom('empresa', org.id, input.custom);
  if (customError) return { ok: false, error: customError };
  const next = { tradeName, legalName: text(input.legalName), cnpj, city: text(input.city), uf, site: link(input.site), linkedin: link(input.linkedin), segmentId: input.segmentId, sizeId: input.sizeId };
  await db.update(organizations).set(next).where(eq(organizations.id, org.id));
  await db.update(accounts).set({ originId: input.originId, ownerId }).where(eq(accounts.id, accountId));
  if (ownerId !== account?.ownerId) await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: 'ownerId', before: account?.ownerId as never, after: ownerId as never, actorId: me.id });
  await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: 'empresa_editada', before: { tradeName: org.tradeName, cnpj: org.cnpj, segmentId: org.segmentId } as never, after: next as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

export type ContactInput = {
  id: number | null;
  name: string;
  /** Como a pessoa escreveu. Se casar com um cargo da lista (nome ou apelido), o contato fica ligado a ele. */
  title: string;
  email: string;
  phone: string;
  linkedin: string;
  roles: ContactRole[];
  primary: boolean;
  custom: Record<string, number | null>;
};

/**
 * Cria ou edita uma pessoa do cliente. O cargo é um campo só: o texto fica como
 * foi escrito e, se casar com a lista, liga ao cargo. O que não casa aparece em
 * Ajustes para virar valor ou apelido, sem travar quem está cadastrando.
 */
export async function saveContact(accountId: number, input: ContactInput): Promise<Result> {
  const { me, org } = await accountOrg(accountId);
  if (!org) return { ok: false, error: 'Sem acesso a este cliente.' };
  const name = text(input.name);
  if (!name) return { ok: false, error: 'Escreva o nome da pessoa.' };
  const email = text(input.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'E-mail inválido.' };
  const roles = input.roles.filter((r) => ROLES.includes(r));
  let current: typeof contacts.$inferSelect | undefined;
  if (input.id) {
    [current] = await db.select().from(contacts).innerJoin(accountContacts, eq(accountContacts.contactId, contacts.id)).where(and(eq(contacts.id, input.id), eq(accountContacts.accountId, accountId))).then((r) => r.map((x) => x.contacts));
    if (!current) return { ok: false, error: 'Contato não encontrado neste cliente.' };
  }
  const title = text(input.title);
  const cargos = title ? await db.select().from(taxonomyValues).where(eq(taxonomyValues.taxonomy, 'cargo')) : [];
  const titleId = title ? (findValue(cargos.filter((c) => c.active || c.id === current?.titleId), title)?.id ?? null) : null;
  const values = { name, titleId, title, email, phone: text(input.phone), linkedin: link(input.linkedin) };
  const contactId = await db.transaction(async (tx) => {
    let id = current?.id;
    if (id) await tx.update(contacts).set(values).where(eq(contacts.id, id));
    else {
      [{ id }] = await tx.insert(contacts).values({ ...values, organizationId: org.id }).returning({ id: contacts.id });
      await tx.insert(accountContacts).values({ accountId, contactId: id, roles, primary: input.primary });
    }
    if (input.primary) await tx.update(accountContacts).set({ primary: false }).where(and(eq(accountContacts.accountId, accountId), ne(accountContacts.contactId, id!)));
    await tx.update(accountContacts).set({ roles, primary: input.primary }).where(and(eq(accountContacts.accountId, accountId), eq(accountContacts.contactId, id!)));
    return id!;
  });
  const customError = await saveCustom('contato', contactId, input.custom);
  if (customError) return { ok: false, error: customError };
  await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: current ? 'contato_editado' : 'contato_criado', after: { contactId, name } as never, actorId: me.id });
  revalidatePath(`/clientes/${accountId}`);
  return { ok: true };
}

/** Tira a pessoa da lista do cliente. O contato fica na base (pode estar em entregas e conversas). */
export async function removeContact(accountId: number, contactId: number): Promise<Result> {
  const { me, org } = await accountOrg(accountId);
  if (!org) return { ok: false, error: 'Sem acesso a este cliente.' };
  await db.delete(accountContacts).where(and(eq(accountContacts.accountId, accountId), eq(accountContacts.contactId, contactId)));
  await db.update(contacts).set({ active: false }).where(eq(contacts.id, contactId));
  await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: 'contato_removido', after: { contactId } as never, actorId: me.id });
  revalidatePath(`/clientes/${accountId}`);
  return { ok: true };
}

/** Troca um valor de lista direto na ficha, sem abrir o formulário. `list` é a chave da lista. */
export async function setCompanyValue(accountId: number, list: string, valueId: number | null): Promise<Result> {
  const { me, org } = await accountOrg(accountId);
  if (!org) return { ok: false, error: 'Sem acesso a este cliente.' };
  const [account] = await db.select({ originId: accounts.originId }).from(accounts).where(eq(accounts.id, accountId));
  const column = { segmento: 'segmentId', porte: 'sizeId', origem_conta: 'originId' } as const;
  if (list in column) {
    const key = column[list as keyof typeof column];
    const current = key === 'originId' ? account?.originId : org[key];
    const bad = await checkValues([{ taxonomy: list, id: valueId, current }]);
    if (bad) return { ok: false, error: bad };
    if (key === 'originId') await db.update(accounts).set({ originId: valueId }).where(eq(accounts.id, accountId));
    else await db.update(organizations).set({ [key]: valueId }).where(eq(organizations.id, org.id));
  } else {
    const bad = await saveCustom('empresa', org.id, { [list]: valueId });
    if (bad) return { ok: false, error: bad };
  }
  await db.insert(auditLog).values({ entityType: 'conta', entityId: accountId, field: `lista:${list}`, after: valueId as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}
