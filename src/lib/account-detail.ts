import 'server-only';

import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';

import { db } from '@/db';
import {
  accountContacts,
  accounts,
  contacts,
  contractChanges,
  contractItems,
  contracts,
  deliveredItems,
  deliveries,
  deliveryReviews,
  deliveryTypes,
  icpCriteria,
  icpExamples,
  icpVersions,
  interactions,
  mentions,
  organizations,
  pages,
  people,
  projects,
  services,
  spaces,
  tasks,
  taxonomyValues,
} from '@/db/schema';

/** Tudo o que a página do cliente cruza, numa ida ao banco por assunto. */
export async function accountDetail(accountId: number) {
  const [base] = await db
    .select({ account: accounts, org: organizations, owner: people.name, segment: taxonomyValues.label })
    .from(accounts)
    .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
    .innerJoin(people, eq(people.id, accounts.ownerId))
    .leftJoin(taxonomyValues, eq(taxonomyValues.id, organizations.segmentId))
    .where(eq(accounts.id, accountId));
  if (!base) return null;

  const [contactRows, contractRows, itemRows, changeRows, projectRows, interactionRows, notePages, icp, deliveryRows, backlinks] = await Promise.all([
    db
      .select({ id: contacts.id, name: contacts.name, title: contacts.title, titleId: contacts.titleId, cargo: sql<string | null>`(select label from taxonomy_values v where v.id = ${contacts.titleId})`, email: contacts.email, phone: contacts.phone, linkedin: contacts.linkedin, roles: accountContacts.roles, primary: accountContacts.primary })
      .from(accountContacts)
      .innerJoin(contacts, eq(contacts.id, accountContacts.contactId))
      .where(eq(accountContacts.accountId, accountId))
      .orderBy(desc(accountContacts.primary), asc(contacts.name)),
    db.select().from(contracts).where(eq(contracts.accountId, accountId)).orderBy(desc(contracts.startOn)),
    db
      .select({ id: contractItems.id, contractId: contractItems.contractId, service: services.name, short: services.shortName, billing: contractItems.billing, amountCents: contractItems.amountCents, volume: contractItems.volumePerCycle, unit: deliveryTypes.unit, phase: contractItems.phase, startOn: contractItems.startOn, endOn: contractItems.endOn })
      .from(contractItems)
      .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
      .innerJoin(services, eq(services.id, contractItems.serviceId))
      // Só entregas contadas por item (listas) têm volume por ciclo.
      .leftJoin(deliveryTypes, and(eq(deliveryTypes.id, services.deliveryTypeId), eq(deliveryTypes.tracksItems, true)))
      .where(eq(contracts.accountId, accountId)),
    db
      .select({ id: contractChanges.id, contractId: contractChanges.contractId, kind: contractChanges.kind, on: contractChanges.effectiveOn, before: contractChanges.beforeCents, after: contractChanges.afterCents, note: contractChanges.note })
      .from(contractChanges)
      .innerJoin(contracts, eq(contracts.id, contractChanges.contractId))
      .where(eq(contracts.accountId, accountId))
      .orderBy(desc(contractChanges.effectiveOn)),
    db
      .select({ id: projects.id, name: projects.name, space: spaces.name, status: projects.status, owner: people.name, ownerId: projects.ownerId, contractItemId: projects.contractItemId, open: sql<number>`(select count(*) from tasks t join statuses s on s.id = t.status_id where t.project_id = ${projects.id} and s.category not in ('concluido','cancelado'))::int`, total: sql<number>`(select count(*) from tasks t where t.project_id = ${projects.id})::int` })
      .from(projects)
      .innerJoin(spaces, eq(spaces.id, projects.spaceId))
      .leftJoin(people, eq(people.id, projects.ownerId))
      .where(eq(projects.accountId, accountId))
      .orderBy(asc(projects.name)),
    db
      .select({ id: interactions.id, at: interactions.at, title: interactions.title, summary: interactions.summary, nextStep: interactions.nextStep, type: taxonomyValues.label, pageId: interactions.pageId, durationMin: interactions.durationMin })
      .from(interactions)
      .innerJoin(taxonomyValues, eq(taxonomyValues.id, interactions.typeId))
      .where(eq(interactions.accountId, accountId))
      .orderBy(desc(interactions.at)),
    db.select({ id: pages.id, title: pages.title, kind: pages.kind, content: pages.content, updatedAt: pages.updatedAt }).from(pages).where(and(eq(pages.entityType, 'conta'), eq(pages.entityId, accountId))).orderBy(asc(pages.id)),
    db.select().from(icpVersions).where(eq(icpVersions.accountId, accountId)).orderBy(desc(icpVersions.number)),
    db
      .select({
        id: deliveries.id,
        on: deliveries.deliveredOn,
        type: deliveryTypes.name,
        taskId: deliveries.taskId,
        task: tasks.title,
        service: services.shortName,
        declared: deliveries.declaredQty,
        count: sql<number>`(select count(*) from ${deliveredItems} i where i.delivery_id = ${deliveries.id})::int`,
        rejected: sql<number>`(select count(*) from ${deliveredItems} i where i.delivery_id = ${deliveries.id} and i.status = 'rejeitado')::int`,
        reviewed: sql<boolean>`exists (select 1 from ${deliveryReviews} r where r.delivery_id = ${deliveries.id})`,
      })
      .from(deliveries)
      .innerJoin(deliveryTypes, eq(deliveryTypes.id, deliveries.typeId))
      .innerJoin(tasks, eq(tasks.id, deliveries.taskId))
      .innerJoin(contractItems, eq(contractItems.id, deliveries.contractItemId))
      .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
      .innerJoin(services, eq(services.id, contractItems.serviceId))
      .where(eq(contracts.accountId, accountId))
      .orderBy(desc(deliveries.deliveredOn)),
    db.select({ type: mentions.sourceType, id: mentions.sourceId }).from(mentions).where(and(eq(mentions.targetType, 'conta'), eq(mentions.targetId, accountId))),
  ]);

  // Empresas entregues pelo CNPJ: total distinto e repetidas entre parciais.
  const deliveryIds = deliveryRows.map((d) => d.id);
  const orgCounts = deliveryIds.length
    ? await db
        .select({ orgId: deliveredItems.organizationId, n: sql<number>`count(*)::int` })
        .from(deliveredItems)
        .where(and(inArray(deliveredItems.deliveryId, deliveryIds), ne(deliveredItems.status, 'rejeitado')))
        .groupBy(deliveredItems.organizationId)
    : [];

  // ICP vigente, estruturado.
  const current = icp.find((v) => v.status === 'vigente') ?? icp[0] ?? null;
  const [criteria, examples] = current
    ? await Promise.all([
        db.select({ dimension: icpCriteria.dimension, operator: icpCriteria.operator, value: taxonomyValues.label }).from(icpCriteria).innerJoin(taxonomyValues, eq(taxonomyValues.id, icpCriteria.valueId)).where(eq(icpCriteria.versionId, current.id)),
        db.select({ name: organizations.tradeName, verdict: icpExamples.verdict, reason: icpExamples.reason }).from(icpExamples).innerJoin(organizations, eq(organizations.id, icpExamples.organizationId)).where(eq(icpExamples.versionId, current.id)),
      ])
    : [[], []];
  const approver = current?.approvedByContactId ? contactRows.find((c) => c.id === current.approvedByContactId)?.name ?? null : null;

  // Quem menciona o cliente (backlinks).
  const pageIds = backlinks.filter((b) => b.type === 'pagina').map((b) => b.id);
  const taskIds = backlinks.filter((b) => b.type === 'tarefa').map((b) => b.id);
  const [pageLinks, taskLinks] = await Promise.all([
    pageIds.length ? db.select({ id: pages.id, label: pages.title, kind: pages.kind }).from(pages).where(inArray(pages.id, pageIds)) : [],
    taskIds.length ? db.select({ id: tasks.id, label: tasks.title }).from(tasks).where(inArray(tasks.id, taskIds)) : [],
  ]);

  return {
    account: base.account,
    org: base.org,
    owner: base.owner,
    segment: base.segment,
    contacts: contactRows,
    contracts: contractRows.map((c) => ({ ...c, items: itemRows.filter((i) => i.contractId === c.id), changes: changeRows.filter((ch) => ch.contractId === c.id) })),
    projects: projectRows,
    interactions: interactionRows,
    notes: notePages,
    icp: current ? { ...current, criteria, examples, approver, versions: icp.length } : null,
    deliveries: deliveryRows,
    deliveredCompanies: orgCounts.length,
    repeatedCompanies: orgCounts.filter((o) => o.n > 1).length,
    mentionedIn: [...pageLinks.map((p) => ({ type: 'pagina' as const, id: p.id, label: p.label, kind: p.kind })), ...taskLinks.map((t) => ({ type: 'tarefa' as const, id: t.id, label: t.label, kind: null }))],
  };
}

export type AccountDetail = NonNullable<Awaited<ReturnType<typeof accountDetail>>>;
