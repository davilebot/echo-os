import 'server-only';

import { aliasedTable, and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';

import { db } from '@/db';
import {
  accounts,
  checklistItems,
  organizations,
  people,
  priorities,
  projects,
  services,
  contractItems,
  spaces,
  statuses,
  taskBlocks,
  taskTypes,
  tasks,
  type StatusCategory,
} from '@/db/schema';
import { visibleProjectIds } from './access';
import { daysBetween, todayISO } from './format';
import type { Me } from './session';

/** Uma linha de tarefa já com tudo que as visões mostram. Serializável (vai ao cliente). */
export type TaskRow = {
  id: number;
  title: string;
  statusId: number;
  status: string;
  category: StatusCategory;
  typeId: number;
  type: string;
  typeIcon: string;
  priority: string | null;
  priorityTone: 'gray' | 'amber' | 'red' | null;
  priorityRank: number;
  assigneeId: number | null;
  assignee: string | null;
  projectId: number;
  project: string;
  space: string;
  service: string | null;
  accountId: number | null;
  account: string | null;
  startOn: string | null;
  internalDue: string | null;
  clientDue: string | null;
  /** O prazo que vale para atraso: o combinado com o cliente, ou o interno. */
  due: string | null;
  lateDays: number;
  done: boolean;
  checklistDone: number;
  checklistTotal: number;
  blocked: boolean;
  rank: number;
  parentId: number | null;
};

export type TaskScope = { accountId?: number; projectId?: number; assigneeId?: number; spaceId?: number; open?: boolean };

export async function listTasks(me: Me, scope: TaskScope = {}): Promise<TaskRow[]> {
  const visible = await visibleProjectIds(me);
  const where: SQL[] = [];
  if (visible !== 'all') where.push(visible.length ? inArray(tasks.projectId, visible) : sql`false`);
  if (scope.accountId) where.push(eq(projects.accountId, scope.accountId));
  if (scope.projectId) where.push(eq(tasks.projectId, scope.projectId));
  if (scope.assigneeId) where.push(eq(tasks.assigneeId, scope.assigneeId));
  if (scope.spaceId) where.push(eq(projects.spaceId, scope.spaceId));
  if (scope.open) where.push(sql`${statuses.category} not in ('concluido', 'cancelado')`);

  const org = aliasedTable(organizations, 'org');
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      statusId: tasks.statusId,
      status: statuses.name,
      category: statuses.category,
      statusPos: statuses.position,
      typeId: tasks.typeId,
      type: taskTypes.name,
      typeIcon: taskTypes.icon,
      priority: priorities.name,
      priorityTone: priorities.tone,
      priorityRank: priorities.position,
      assigneeId: tasks.assigneeId,
      assignee: people.name,
      projectId: tasks.projectId,
      project: projects.name,
      space: spaces.name,
      service: services.shortName,
      accountId: projects.accountId,
      account: org.tradeName,
      startOn: tasks.startOn,
      internalDue: tasks.internalDue,
      clientDue: tasks.clientDue,
      rank: tasks.rank,
      parentId: tasks.parentId,
      checklistDone: sql<number>`(select count(*) from ${checklistItems} c where c.task_id = ${tasks.id} and c.done_at is not null)::int`,
      checklistTotal: sql<number>`(select count(*) from ${checklistItems} c where c.task_id = ${tasks.id})::int`,
      blocked: sql<boolean>`exists (select 1 from ${taskBlocks} b where b.task_id = ${tasks.id} and b.resolved_at is null)`,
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
    .leftJoin(priorities, eq(priorities.id, tasks.priorityId))
    .leftJoin(people, eq(people.id, tasks.assigneeId))
    .where(where.length ? and(...where, isNull(tasks.parentId)) : isNull(tasks.parentId))
    .orderBy(asc(statuses.position), asc(tasks.rank), asc(tasks.id));

  const today = todayISO();
  return rows.map(({ statusPos, ...row }) => {
    void statusPos;
    const done = row.category === 'concluido' || row.category === 'cancelado';
    const due = row.clientDue ?? row.internalDue;
    const lateDays = !done && due ? Math.max(0, daysBetween(due, today)) : 0;
    return { ...row, priorityRank: row.priorityRank ?? 1, due, lateDays, done };
  });
}

export async function statusOptions() {
  return db.select({ id: statuses.id, name: statuses.name, category: statuses.category, position: statuses.position }).from(statuses).orderBy(asc(statuses.position));
}

export async function peopleOptions() {
  return db.select({ id: people.id, name: people.name }).from(people).where(eq(people.active, true)).orderBy(asc(people.name));
}

export async function priorityOptions() {
  return db.select({ id: priorities.id, name: priorities.name, tone: priorities.tone }).from(priorities).orderBy(asc(priorities.position));
}

export type Options = {
  statuses: Awaited<ReturnType<typeof statusOptions>>;
  people: Awaited<ReturnType<typeof peopleOptions>>;
  priorities: Awaited<ReturnType<typeof priorityOptions>>;
};

export async function taskOptions(): Promise<Options> {
  const [s, p, pr] = await Promise.all([statusOptions(), peopleOptions(), priorityOptions()]);
  return { statuses: s, people: p, priorities: pr };
}
