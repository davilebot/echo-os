/**
 * Motor das rotinas. Sem 'server-only' de propósito: o seed usa o mesmo código
 * que as telas, então a demonstração nasce exatamente como nasceria de verdade.
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

import * as s from '@/db/schema';
import { todayISO, workday } from '@/lib/format';

type DB = PostgresJsDatabase<typeof s>;
type Step = typeof s.templateSteps.$inferSelect;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function stepsOf(db: DB, templateId: number) {
  return db.select().from(s.templateSteps).where(eq(s.templateSteps.templateId, templateId)).orderBy(asc(s.templateSteps.position));
}

async function firstStatus(db: DB) {
  const [row] = await db.select().from(s.statuses).orderBy(asc(s.statuses.position)).limit(1);
  return row;
}

async function decisionType(db: DB) {
  const [row] = await db.select().from(s.taskTypes).where(eq(s.taskTypes.key, 'decisao'));
  return row?.id;
}

/**
 * Cria as tarefas a partir de um passo, em sequência, até a próxima decisão
 * (que entra como pergunta) ou até um "repetir" (que espera o ciclo fechar).
 * Assim a pessoa vê as atividades previstas, com prazo, sem gerar o infinito.
 */
/** Quem recebe as tarefas: o responsável pelo serviço, ou o gestor dele. */
async function audienceOwner(db: DB, project: typeof s.projects.$inferSelect, audience: s.RoutineAudience) {
  if (audience === 'responsavel' || !project.ownerId) return project.ownerId;
  const [m] = await db.select({ supervisorId: s.memberships.supervisorId }).from(s.memberships).where(and(eq(s.memberships.personId, project.ownerId), isNull(s.memberships.endOn))).limit(1);
  return m?.supervisorId ?? null;
}

async function generateFrom(db: DB, project: typeof s.projects.$inferSelect, steps: Step[], startIndex: number, base: string, prevTaskId: number | null, occurrence: number, actorId: number) {
  const status = await firstStatus(db);
  const [routine] = await db.select().from(s.projectTemplates).where(eq(s.projectTemplates.id, steps[0].templateId));
  const owner = await audienceOwner(db, project, routine.audience);
  // Sem gestor acima do responsável, a rotina do gestor não tem para quem ir.
  if (routine.audience === 'gestor' && !owner) return [];
  const decision = await decisionType(db);
  let prev = prevTaskId;
  let date = base;
  const created: number[] = [];
  for (let i = startIndex; i < steps.length; i++) {
    const step = steps[i];
    if (step.kind === 'repetir') break;
    // Passo que espera outra rotina: só nasce quando o passo esperado for concluído (releaseWaiting).
    if (step.waitForStepId && !(await waitedDone(db, project.id, step.waitForStepId))) break;
    const due = workday(addDays(date, step.delayDays));
    const typeId = step.kind === 'decisao' ? decision ?? step.taskTypeId : step.taskTypeId;
    if (!typeId) throw new Error(`Passo sem tipo: ${step.title}`);
    const [task] = await db
      .insert(s.tasks)
      .values({
        projectId: project.id,
        typeId,
        title: occurrence > 1 && step.kind !== 'decisao' ? `${step.title} · ciclo ${occurrence}` : step.title,
        statusId: status.id,
        assigneeId: step.assignee === 'pessoa' && step.assigneeId ? step.assigneeId : owner,
        dueOn: due,
        startOn: prev ? null : date,
        templateStepId: step.id,
        occurrence,
        origin: 'modelo',
        createdById: actorId,
        rank: step.position + occurrence * 100,
      })
      .returning({ id: s.tasks.id });
    if (step.checklist.length) await db.insert(s.checklistItems).values(step.checklist.map((c, position) => ({ taskId: task.id, text: c.text, required: c.required, position })));
    if (prev) await db.insert(s.taskDependencies).values({ beforeId: prev, afterId: task.id, lagDays: step.delayDays });
    created.push(task.id);
    if (step.kind === 'decisao') break;
    // Em paralelo: sai do mesmo ponto e não segura a rotina, então a sequência continua do anterior.
    if (step.parallel) continue;
    prev = task.id;
    date = due;
  }
  return created;
}

async function waitedDone(db: DB, projectId: number, stepId: number) {
  const [row] = await db.select({ id: s.tasks.id }).from(s.tasks).where(and(eq(s.tasks.projectId, projectId), eq(s.tasks.templateStepId, stepId), sql`${s.tasks.completedAt} is not null`)).limit(1);
  return Boolean(row);
}

/**
 * Concluiu um passo que outra rotina esperava: cria o passo que esperava (e os
 * seguintes dele), contando o prazo a partir de hoje. Só na primeira vez.
 */
async function releaseWaiting(db: DB, project: typeof s.projects.$inferSelect, stepId: number, actorId: number, today: string) {
  const waiting = await db.select().from(s.templateSteps).where(eq(s.templateSteps.waitForStepId, stepId));
  const created: number[] = [];
  for (const w of waiting) {
    if (await occurrenceExists(db, project.id, w.id, 1)) continue;
    const steps = await stepsOf(db, w.templateId);
    const index = steps.findIndex((st) => st.id === w.id);
    // O passo anterior da rotina que espera, se já existe, fica como dependência.
    const before = index > 0 ? (await db.select({ id: s.tasks.id }).from(s.tasks).where(and(eq(s.tasks.projectId, project.id), eq(s.tasks.templateStepId, steps[index - 1].id))).orderBy(desc(s.tasks.id)).limit(1))[0] : undefined;
    if (index > 0 && !before) continue;
    created.push(...(await generateFrom(db, project, steps, index, today, before?.id ?? null, 1, actorId)));
  }
  return created;
}

/** O gatilho: o serviço entrou no contrato, a rotina dele começa. */
export async function startRoutine(db: DB, projectId: number, templateId: number, startOn: string, actorId: number) {
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, projectId));
  const steps = await stepsOf(db, templateId);
  if (!project || !steps.length) return [];
  return generateFrom(db, project, steps, 0, startOn, null, 1, actorId);
}

/** Mesmo dia N meses depois; em mês mais curto, o último dia dele. */
export function monthsLater(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Mesmo dia do mês seguinte; em mês mais curto, o último dia dele. */
export const nextMonthSameDay = (iso: string) => monthsLater(iso, 1);

async function occurrenceExists(db: DB, projectId: number, stepId: number, occurrence: number) {
  const [row] = await db.select({ id: s.tasks.id }).from(s.tasks).where(and(eq(s.tasks.projectId, projectId), eq(s.tasks.templateStepId, stepId), eq(s.tasks.occurrence, occurrence))).limit(1);
  return Boolean(row);
}

/**
 * De onde conta o próximo ciclo, pela cadência do "repetir". O resultado é a
 * base: o primeiro passo do ciclo vence em base + prazo dele.
 */
async function cycleBase(db: DB, projectId: number, repeat: Step, first: Step, occurrence: number, today: string) {
  if (repeat.cadence === 'mesmo_dia') {
    // Conta sempre do primeiro ciclo (N meses depois dele), não do anterior: o anterior pode ter
    // ido para o próximo dia útil, e somar a partir dele faria o dia escorregar mês a mês.
    const [anchor] = await db.select({ dueOn: s.tasks.dueOn }).from(s.tasks).where(and(eq(s.tasks.projectId, projectId), eq(s.tasks.templateStepId, first.id), eq(s.tasks.occurrence, 1))).limit(1);
    if (anchor?.dueOn) return addDays(monthsLater(anchor.dueOn, occurrence), -first.delayDays);
  }
  return addDays(today, repeat.delayDays);
}

/**
 * Cadência "após a primeira parcial": a primeira entrega registrada numa tarefa
 * abre o próximo ciclo, N dias depois dela, sem esperar o saldo fechar. Rodar de
 * novo não cria nada (o ciclo seguinte já existe).
 */
export async function openCycleOnFirstDelivery(db: DB, taskId: number, deliveredOn: string, actorId: number) {
  const [task] = await db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
  if (!task?.templateStepId) return [];
  const [own] = await db.select({ templateId: s.templateSteps.templateId }).from(s.templateSteps).where(eq(s.templateSteps.id, task.templateStepId));
  const steps = await stepsOf(db, own.templateId);
  const repeat = steps.find((st) => st.kind === 'repetir' && st.cadence === 'apos_primeira_entrega' && st.jumpToStepId === task.templateStepId);
  if (!repeat) return [];
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, task.projectId));
  const target = steps.findIndex((st) => st.id === task.templateStepId);
  if (await occurrenceExists(db, project.id, task.templateStepId, task.occurrence + 1)) return [];
  // Sem ligação com a tarefa atual: concluir a lista depois não mexe no prazo do novo ciclo.
  return generateFrom(db, project, steps, target, addDays(deliveredOn, repeat.delayDays), null, task.occurrence + 1, actorId);
}

/**
 * Depois que uma tarefa da rotina termina: decide o próximo passo (pela
 * resposta, se for decisão) e cria o que ainda não existe. Se o próximo já foi
 * previsto, só o libera (o prazo passa a contar da conclusão real).
 */
export async function advanceRoutine(db: DB, taskId: number, actorId: number, today: string) {
  const [task] = await db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
  if (!task?.templateStepId) return [];
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, task.projectId));
  const [own] = await db.select({ templateId: s.templateSteps.templateId }).from(s.templateSteps).where(eq(s.templateSteps.id, task.templateStepId));
  if (!project || !own) return [];
  const steps = await stepsOf(db, own.templateId);
  const index = steps.findIndex((st) => st.id === task.templateStepId);
  if (index < 0) return [];
  const step = steps[index];
  const released = await releaseWaiting(db, project, step.id, actorId, today);

  // Fim do onboarding: o item do contrato passa para operação.
  if (step.endsOnboarding && project.contractItemId) {
    await db.update(s.contractItems).set({ phase: 'ongoing' }).where(and(eq(s.contractItems.id, project.contractItemId), eq(s.contractItems.phase, 'onboarding')));
  }

  // Passo em paralelo é um ramo: termina nele, a rotina segue pelo caminho principal.
  if (step.parallel) return released;

  // Já existe sucessora prevista no caminho principal: a liberação de prazos cuida dela.
  const [next] = await db
    .select({ id: s.taskDependencies.id })
    .from(s.taskDependencies)
    .innerJoin(s.tasks, eq(s.tasks.id, s.taskDependencies.afterId))
    .leftJoin(s.templateSteps, eq(s.templateSteps.id, s.tasks.templateStepId))
    .where(and(eq(s.taskDependencies.beforeId, taskId), sql`coalesce(${s.templateSteps.parallel}, false) = false`));
  if (next) return released;

  let target = index + 1;
  let occurrence = task.occurrence;
  let base = today;
  if (step.kind === 'decisao' && task.answer === 'nao') {
    if (!step.jumpToStepId) return released;
    target = steps.findIndex((st) => st.id === step.jumpToStepId);
  } else {
    // Os ramos em paralelo deste passo já nasceram com ele.
    while (steps[target]?.parallel) target++;
  }
  const after = steps[target];
  if (!after) return released;
  if (after.kind === 'repetir') {
    if (!after.jumpToStepId) return released;
    target = steps.findIndex((st) => st.id === after.jumpToStepId);
    if (target < 0) return released;
    occurrence += 1;
    if (await occurrenceExists(db, project.id, steps[target].id, occurrence)) return released;
    base = await cycleBase(db, project.id, after, steps[target], task.occurrence, today);
  }
  if (target < 0) return released;
  return [...released, ...(await generateFrom(db, project, steps, target, base, task.id, occurrence, actorId))];
}

/**
 * Cria o projeto do item do contrato e dispara as rotinas do serviço (a do
 * responsável e, se houver, a do gestor dele). O responsável é escolhido por
 * serviço: por padrão, o dono da conta.
 */
export async function provisionItem(db: DB, itemId: number, actorId: number, ownerId?: number | null) {
  const [row] = await db
    .select({ item: s.contractItems, contract: s.contracts, service: s.services, account: s.accounts, org: s.organizations })
    .from(s.contractItems)
    .innerJoin(s.contracts, eq(s.contracts.id, s.contractItems.contractId))
    .innerJoin(s.services, eq(s.services.id, s.contractItems.serviceId))
    .innerJoin(s.accounts, eq(s.accounts.id, s.contracts.accountId))
    .innerJoin(s.organizations, eq(s.organizations.id, s.accounts.organizationId))
    .where(eq(s.contractItems.id, itemId));
  if (!row) throw new Error('Item não encontrado.');
  const routines = await db.select().from(s.projectTemplates).where(eq(s.projectTemplates.serviceId, row.service.id)).orderBy(asc(s.projectTemplates.audience));
  const spaceId = row.service.spaceId ?? (await db.select({ id: s.spaces.id }).from(s.spaces).orderBy(asc(s.spaces.position)).limit(1))[0].id;
  const startOn = row.item.startOn ?? row.contract.startOn ?? todayISO();
  const [project] = await db
    .insert(s.projects)
    .values({ spaceId, name: `${row.service.shortName} · ${row.org.tradeName}`, accountId: row.account.id, contractItemId: itemId, ownerId: ownerId ?? row.account.ownerId, startOn })
    .returning();
  const tasks: number[] = [];
  for (const routine of routines) tasks.push(...(await startRoutine(db, project.id, routine.id, startOn, actorId)));
  return { projectId: project.id, tasks };
}

/** A trilha de cada rotina do projeto: feito, aberto agora e previsto. */
export async function routineTracks(db: DB, projectId: number) {
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, projectId));
  if (!project?.contractItemId) return [];
  const [item] = await db.select({ serviceId: s.contractItems.serviceId }).from(s.contractItems).where(eq(s.contractItems.id, project.contractItemId));
  const routines = await db.select().from(s.projectTemplates).where(eq(s.projectTemplates.serviceId, item.serviceId)).orderBy(asc(s.projectTemplates.audience));
  const tasks = await db
    .select({ id: s.tasks.id, stepId: s.tasks.templateStepId, occurrence: s.tasks.occurrence, dueOn: s.tasks.dueOn, answer: s.tasks.answer, category: s.statuses.category, assignee: s.people.name })
    .from(s.tasks)
    .innerJoin(s.statuses, eq(s.statuses.id, s.tasks.statusId))
    .leftJoin(s.people, eq(s.people.id, s.tasks.assigneeId))
    .where(and(eq(s.tasks.projectId, projectId), sql`${s.tasks.templateStepId} is not null`));
  const out = [];
  routines.sort((a, b) => (a.audience === 'responsavel' ? -1 : 1) - (b.audience === 'responsavel' ? -1 : 1));
  for (const routine of routines) {
    const steps = await stepsOf(db, routine.id);
    const mine = tasks.filter((t) => steps.some((st) => st.id === t.stepId));
    // "Agora" é a primeira aberta; as outras abertas ainda dependem dela (previstas).
    const openIds = mine.filter((t) => t.category !== 'concluido' && t.category !== 'cancelado').map((t) => t.id);
    const now = openIds.length ? Math.min(...openIds) : null;
    out.push({
      id: routine.id,
      name: routine.name,
      audience: routine.audience,
      cycle: Math.max(1, ...mine.map((t) => t.occurrence)),
      // Encerrada: já começou e não sobrou nada aberto (um "não" sem destino, por exemplo).
      ended: mine.length > 0 && openIds.length === 0,
      assignee: mine[0]?.assignee ?? null,
      steps: steps.map((st) => {
        const last = mine.filter((t) => t.stepId === st.id).sort((a, b) => b.occurrence - a.occurrence || b.id - a.id)[0];
        const state = !last ? 'futuro' : last.category === 'concluido' || last.category === 'cancelado' ? 'feito' : last.id === now ? 'aberto' : 'previsto';
        return { id: st.id, kind: st.kind, title: st.title, delayDays: st.delayDays, jumpTo: st.jumpToStepId ? steps.findIndex((x) => x.id === st.jumpToStepId) + 1 : null, state, taskId: last?.id ?? null, dueOn: last?.dueOn ?? null, answer: last?.answer ?? null };
      }),
    });
  }
  return out;
}
