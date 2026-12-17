'use server';

import { aliasedTable, and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';

import { db } from '@/db';
import {
  accounts,
  auditLog,
  checklistItems,
  comments,
  contractItems,
  deliveredItems,
  deliveries,
  deliveryReviews,
  deliveryTypes,
  icpVersions,
  mentions,
  organizations,
  pages,
  people,
  priorities,
  projects,
  services,
  spaces,
  statuses,
  taskBlocks,
  taskDependencies,
  taskTypes,
  tasks,
  templateSteps,
  projectTemplates,
  taxonomyValues,
  type Doc,
  type StatusCategory,
} from '@/db/schema';
import { visibleProjectIds } from '@/lib/access';
import { deliveryContext } from '@/lib/deliveries';
import { getMe } from '@/lib/session';
import { taskOptions, type Options } from '@/lib/tasks';

export type ActivityItem = { id: string; kind: 'comentario' | 'mudanca'; who: string | null; at: string; text: string; /** Comentário de quem está vendo: pode apagar. */ commentId?: number };

export type TaskDetail = {
  id: number;
  title: string;
  description: Doc | null;
  statusId: number;
  category: StatusCategory;
  typeName: string;
  priorityId: number | null;
  assigneeId: number | null;
  dueOn: string | null;
  answer: 'sim' | 'nao' | null;
  routine: { name: string; step: number; total: number; kind: 'passo' | 'decisao' | 'repetir'; question: string; yes: string | null; no: string | null; icp: 'montar' | 'aprovar' | null } | null;
  startOn: string | null;
  origin: string;
  project: { id: number; name: string };
  space: string;
  service: string | null;
  account: { id: number; name: string } | null;
  checklist: Array<{ id: number; text: string; required: boolean; done: boolean }>;
  block: { id: number; reason: string; waitingOn: string; note: string | null; openedAt: string } | null;
  blockReasons: Array<{ id: number; label: string }>;
  before: Array<{ id: number; title: string; done: boolean; lag: number }>;
  after: Array<{ id: number; title: string; done: boolean; lag: number }>;
  /** Tarefa de entrega: tipo, volume do ciclo e quanto já foi entregue. */
  delivery: { type: string; unit: string; counted: boolean; requiresIcp: boolean; requiresReview: boolean; volume: number | null; delivered: number; topics: string[]; rejectReasons: Array<{ id: number; label: string }> } | null;
  deliveries: Array<{
    id: number;
    icp: number | null;
    topic: string | null;
    on: string;
    type: string;
    declared: number | null;
    link: string | null;
    review: { approved: number; rejected: number; note: string | null; reasonId: number | null } | null;
    items: Array<{ id: number; name: string; cnpj: string | null; status: string; duplicate: boolean }>;
  }>;
  mentionedIn: Array<{ type: string; id: number; label: string }>;
  activity: ActivityItem[];
  options: Options;
};

const FIELD_LABEL: Record<string, string> = {
  status: 'mudou o status',
  assigneeId: 'mudou o responsável',
  priorityId: 'mudou a prioridade',
  dueOn: 'mudou o prazo',
  startOn: 'mudou o início',
  title: 'renomeou a tarefa',
  criada: 'criou a tarefa',
  bloqueio: 'bloqueou',
  bloqueio_resolvido: 'resolveu o bloqueio',
  checklist_feito: 'marcou no checklist',
  checklist_desfeito: 'desmarcou no checklist',
  liberada: 'liberou a tarefa (antecessora concluída)',
  resposta: 'respondeu',
};

export async function getTaskDetail(taskId: number): Promise<TaskDetail | null> {
  const me = await getMe();
  const org = aliasedTable(organizations, 'org');
  const [row] = await db
    .select({
      task: tasks,
      category: statuses.category,
      typeName: taskTypes.name,
      projectName: projects.name,
      space: spaces.name,
      service: services.shortName,
      accountId: accounts.id,
      accountName: org.tradeName,
      stepKind: templateSteps.kind,
      stepPosition: templateSteps.position,
      stepTitle: templateSteps.title,
      routineName: projectTemplates.name,
      routineId: projectTemplates.id,
    })
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(taskTypes, eq(taskTypes.id, tasks.typeId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(spaces, eq(spaces.id, projects.spaceId))
    .leftJoin(contractItems, eq(contractItems.id, projects.contractItemId))
    .leftJoin(services, eq(services.id, contractItems.serviceId))
    .leftJoin(accounts, eq(accounts.id, projects.accountId))
    .leftJoin(org, eq(org.id, accounts.organizationId))
    .leftJoin(templateSteps, eq(templateSteps.id, tasks.templateStepId))
    .leftJoin(projectTemplates, eq(projectTemplates.id, templateSteps.templateId))
    .where(eq(tasks.id, taskId));
  if (!row) return null;
  const visible = await visibleProjectIds(me);
  if (visible !== 'all' && !visible.includes(row.task.projectId)) return null;

  const beforeTask = aliasedTable(tasks, 'bt');
  const beforeStatus = aliasedTable(statuses, 'bs');

  const [checklist, [block], blockReasons, before, after, dels, notes, changes, backlinks, options] = await Promise.all([
    db.select().from(checklistItems).where(eq(checklistItems.taskId, taskId)).orderBy(asc(checklistItems.position)),
    db
      .select({ id: taskBlocks.id, reason: taxonomyValues.label, waitingOn: taskBlocks.waitingOn, note: taskBlocks.note, openedAt: taskBlocks.openedAt })
      .from(taskBlocks)
      .innerJoin(taxonomyValues, eq(taxonomyValues.id, taskBlocks.reasonId))
      .where(and(eq(taskBlocks.taskId, taskId), isNull(taskBlocks.resolvedAt))),
    db.select({ id: taxonomyValues.id, label: taxonomyValues.label }).from(taxonomyValues).where(and(eq(taxonomyValues.taxonomy, 'motivo_bloqueio'), eq(taxonomyValues.active, true))).orderBy(asc(taxonomyValues.position)),
    db
      .select({ id: beforeTask.id, title: beforeTask.title, category: beforeStatus.category, lag: taskDependencies.lagDays })
      .from(taskDependencies)
      .innerJoin(beforeTask, eq(beforeTask.id, taskDependencies.beforeId))
      .innerJoin(beforeStatus, eq(beforeStatus.id, beforeTask.statusId))
      .where(eq(taskDependencies.afterId, taskId)),
    db
      .select({ id: beforeTask.id, title: beforeTask.title, category: beforeStatus.category, lag: taskDependencies.lagDays })
      .from(taskDependencies)
      .innerJoin(beforeTask, eq(beforeTask.id, taskDependencies.afterId))
      .innerJoin(beforeStatus, eq(beforeStatus.id, beforeTask.statusId))
      .where(eq(taskDependencies.beforeId, taskId)),
    db
      .select({ id: deliveries.id, on: deliveries.deliveredOn, type: deliveryTypes.name, declared: deliveries.declaredQty, link: deliveries.link, topic: deliveries.topic, contractItemId: deliveries.contractItemId, icp: icpVersions.number })
      .from(deliveries)
      .innerJoin(deliveryTypes, eq(deliveryTypes.id, deliveries.typeId))
      .leftJoin(icpVersions, eq(icpVersions.id, deliveries.icpVersionId))
      .where(eq(deliveries.taskId, taskId))
      .orderBy(asc(deliveries.deliveredOn)),
    db.select({ id: comments.id, body: comments.body, at: comments.createdAt, who: people.name, authorId: comments.authorId }).from(comments).leftJoin(people, eq(people.id, comments.authorId)).where(and(eq(comments.entityType, 'tarefa'), eq(comments.entityId, taskId))),
    db.select({ id: auditLog.id, field: auditLog.field, after: auditLog.after, at: auditLog.at, who: people.name }).from(auditLog).leftJoin(people, eq(people.id, auditLog.actorId)).where(and(eq(auditLog.entityType, 'tarefa'), eq(auditLog.entityId, taskId))).orderBy(desc(auditLog.at)).limit(40),
    db.select({ type: mentions.sourceType, id: mentions.sourceId }).from(mentions).where(and(eq(mentions.targetType, 'tarefa'), eq(mentions.targetId, taskId))),
    taskOptions(),
  ]);

  // Entregas: cada empresa pelo CNPJ, com aviso de repetida para o mesmo cliente.
  const delIds = dels.map((d) => d.id);
  const [items, reviews] = delIds.length
    ? await Promise.all([
        db
          .select({ id: deliveredItems.id, deliveryId: deliveredItems.deliveryId, orgId: deliveredItems.organizationId, name: organizations.tradeName, cnpj: organizations.cnpj, status: deliveredItems.status })
          .from(deliveredItems)
          .innerJoin(organizations, eq(organizations.id, deliveredItems.organizationId))
          .where(inArray(deliveredItems.deliveryId, delIds))
          .orderBy(asc(organizations.tradeName)),
        db.select().from(deliveryReviews).where(inArray(deliveryReviews.deliveryId, delIds)),
      ])
    : [[], []];
  const repeated = new Set<string>();
  if (items.length && row.accountId) {
    const accountItems = await db.select({ id: contractItems.id }).from(contractItems).innerJoin(sql`contracts c`, sql`c.id = ${contractItems.contractId}`).where(sql`c.account_id = ${row.accountId}`);
    const prior = await db
      .select({ orgId: deliveredItems.organizationId, deliveryId: deliveredItems.deliveryId })
      .from(deliveredItems)
      .innerJoin(deliveries, eq(deliveries.id, deliveredItems.deliveryId))
      .where(and(inArray(deliveries.contractItemId, accountItems.map((i) => i.id)), inArray(deliveredItems.organizationId, items.map((i) => i.orgId)), ne(deliveredItems.status, 'rejeitado')));
    for (const item of items) {
      const earlier = prior.filter((p) => p.orgId === item.orgId && p.deliveryId < item.deliveryId);
      if (earlier.length) repeated.add(`${item.deliveryId}:${item.orgId}`);
    }
  }

  // Quem menciona esta tarefa.
  const pageIds = backlinks.filter((b) => b.type === 'pagina').map((b) => b.id);
  const taskIds = backlinks.filter((b) => b.type === 'tarefa').map((b) => b.id);
  const [pageRows, taskRows] = await Promise.all([
    pageIds.length ? db.select({ id: pages.id, label: pages.title }).from(pages).where(inArray(pages.id, pageIds)) : [],
    taskIds.length ? db.select({ id: tasks.id, label: tasks.title }).from(tasks).where(inArray(tasks.id, taskIds)) : [],
  ]);

  const nameOf = (id: unknown, list: Array<{ id: number; name: string }>) => list.find((x) => x.id === Number(id))?.name ?? null;
  const activity: ActivityItem[] = [
    ...notes.map((c) => ({ id: `c${c.id}`, kind: 'comentario' as const, who: c.who, at: c.at.toISOString(), text: c.body, commentId: c.authorId === me.id ? c.id : undefined })),
    ...changes.map((a) => {
      let detail = '';
      if (a.field === 'status') detail = nameOf(a.after, options.statuses) ?? '';
      else if (a.field === 'assigneeId') detail = nameOf(a.after, options.people) ?? 'ninguém';
      else if (a.field === 'priorityId') detail = nameOf(a.after, options.priorities) ?? 'sem prioridade';
      else if (a.after && typeof a.after !== 'object') detail = String(a.after);
      const verb = FIELD_LABEL[a.field ?? ''] ?? `mudou ${a.field}`;
      return { id: `a${a.id}`, kind: 'mudanca' as const, who: a.who, at: a.at.toISOString(), text: detail ? `${verb}: ${detail}` : verb };
    }),
  ].sort((x, y) => x.at.localeCompare(y.at));

  const ctx = await deliveryContext(taskId);
  const done = (c: StatusCategory) => c === 'concluido' || c === 'cancelado';
  const t = row.task;
  // Opções das listas que a entrega usa: tema da sessão e motivo de rejeição na conferência.
  const deliveryLists = ctx ? await db.select({ id: taxonomyValues.id, label: taxonomyValues.label, taxonomy: taxonomyValues.taxonomy }).from(taxonomyValues).where(and(inArray(taxonomyValues.taxonomy, ['tema_treinamento', 'motivo_rejeicao']), eq(taxonomyValues.active, true))).orderBy(asc(taxonomyValues.position)) : [];
  return {
    id: t.id,
    title: t.title,
    description: t.description ?? null,
    statusId: t.statusId,
    category: row.category,
    typeName: row.typeName,
    priorityId: t.priorityId,
    assigneeId: t.assigneeId,
    dueOn: t.dueOn,
    answer: t.answer ?? null,
    routine: row.routineId ? await routineInfo(row.routineId, t.templateStepId!, row.routineName!) : null,
    startOn: t.startOn,
    origin: t.origin,
    project: { id: t.projectId, name: row.projectName },
    space: row.space,
    service: row.service,
    account: row.accountId ? { id: row.accountId, name: row.accountName ?? '' } : null,
    checklist: checklist.map((c) => ({ id: c.id, text: c.text, required: c.required, done: Boolean(c.doneAt) })),
    block: block ? { ...block, openedAt: block.openedAt.toISOString() } : null,
    blockReasons,
    before: before.map((b) => ({ id: b.id, title: b.title, done: done(b.category), lag: b.lag })),
    after: after.map((b) => ({ id: b.id, title: b.title, done: done(b.category), lag: b.lag })),
    delivery: ctx ? { type: ctx.type.name, unit: ctx.type.unit, counted: ctx.type.tracksItems, requiresIcp: ctx.type.requiresIcp, requiresReview: ctx.type.requiresReview, volume: ctx.volume, delivered: ctx.delivered, topics: deliveryLists.filter((v) => v.taxonomy === 'tema_treinamento').map((v) => v.label), rejectReasons: deliveryLists.filter((v) => v.taxonomy === 'motivo_rejeicao').map(({ id, label }) => ({ id, label })) } : null,
    deliveries: dels.map((d) => {
      const review = reviews.find((r) => r.deliveryId === d.id);
      return {
        id: d.id,
        on: d.on,
        icp: d.icp,
        topic: d.topic,
        type: d.type,
        declared: d.declared,
        link: d.link,
        review: review ? { approved: review.approved, rejected: review.rejected, note: review.note, reasonId: review.reasonId } : null,
        items: items.filter((i) => i.deliveryId === d.id).map((i) => ({ id: i.id, name: i.name, cnpj: i.cnpj, status: i.status, duplicate: repeated.has(`${d.id}:${i.orgId}`) })),
      };
    }),
    mentionedIn: [...pageRows.map((p) => ({ type: 'pagina', ...p })), ...taskRows.map((p) => ({ type: 'tarefa', ...p }))],
    activity,
    options,
  };
}

/** Onde a tarefa está na rotina e, numa decisão, para onde vai cada resposta. */
async function routineInfo(routineId: number, stepId: number, name: string) {
  const steps = await db.select({ id: templateSteps.id, kind: templateSteps.kind, title: templateSteps.title, jumpTo: templateSteps.jumpToStepId, icp: templateSteps.icpRole }).from(templateSteps).where(eq(templateSteps.templateId, routineId)).orderBy(asc(templateSteps.position));
  const i = steps.findIndex((st) => st.id === stepId);
  const st = steps[i];
  const label = (x: (typeof steps)[number] | undefined) => (!x ? 'encerra a rotina' : x.kind === 'repetir' ? 'abre o próximo ciclo' : x.title);
  return {
    name,
    step: i + 1,
    total: steps.length,
    kind: st.kind,
    question: st.title,
    yes: st.kind === 'decisao' ? label(steps[i + 1]) : null,
    no: st.kind === 'decisao' ? label(steps.find((x) => x.id === st.jumpTo)) : null,
    icp: st.icp ?? null,
  };
}
