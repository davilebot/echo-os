'use server';

import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { auditLog, contractItems, contracts, projectTemplates, projects, services, statuses, taskTypes, tasks, templateSteps, type Billing, type RoutineAudience, type StepKind } from '@/db/schema';
import { canConfigure, canSeeAccount } from '@/lib/access';
import { provisionItem } from '@/lib/routine-engine';
import { getMe } from '@/lib/session';

type Result = { ok: true } | { ok: false; error: string };

async function admin() {
  const me = await getMe();
  if (!canConfigure(me)) throw new Error('Só a diretoria configura serviços e rotinas.');
  return me;
}

/* ---------------------------------------------------------------------------
   No cliente: adicionar serviço ao contrato (o gatilho) e trocar o responsável
   ------------------------------------------------------------------------ */

export async function addService(input: { accountId: number; serviceId: number; ownerId: number | null; amountCents: number; billing: Billing; startOn: string }): Promise<Result & { projectId?: number; created?: number }> {
  const me = await getMe();
  if (!(await canSeeAccount(me, input.accountId))) return { ok: false, error: 'Sem acesso a este cliente.' };
  const [contract] = await db.select().from(contracts).where(and(eq(contracts.accountId, input.accountId), eq(contracts.status, 'ativo'))).limit(1);
  if (!contract) return { ok: false, error: 'O cliente não tem contrato ativo.' };
  const [item] = await db.insert(contractItems).values({ contractId: contract.id, serviceId: input.serviceId, billing: input.billing, amountCents: input.amountCents, startOn: input.startOn, phase: 'onboarding' }).returning();
  const result = await provisionItem(db, item.id, me.id, input.ownerId);
  await db.insert(auditLog).values({ entityType: 'contrato', entityId: contract.id, field: 'servico_adicionado', after: input.serviceId as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true, projectId: result.projectId, created: result.tasks.length };
}

/** Troca quem cuida do serviço nesta conta e passa as tarefas abertas para a pessoa. */
export async function setServiceOwner(projectId: number, ownerId: number): Promise<Result> {
  const me = await getMe();
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId));
  if (!project?.accountId || !(await canSeeAccount(me, project.accountId))) return { ok: false, error: 'Sem acesso.' };
  const open = await db.select({ id: tasks.id }).from(tasks).innerJoin(statuses, eq(statuses.id, tasks.statusId)).where(and(eq(tasks.projectId, projectId), project.ownerId ? eq(tasks.assigneeId, project.ownerId) : isNull(tasks.assigneeId), sql`${statuses.category} not in ('concluido','cancelado')`));
  await db.update(projects).set({ ownerId }).where(eq(projects.id, projectId));
  if (open.length) await db.update(tasks).set({ assigneeId: ownerId }).where(inArray(tasks.id, open.map((t) => t.id)));
  await db.insert(auditLog).values({ entityType: 'projeto', entityId: projectId, field: 'responsavel', before: project.ownerId as never, after: ownerId as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}

/* ---------------------------------------------------------------------------
   Ajustes: serviços e rotinas (diretoria)
   ------------------------------------------------------------------------ */

export async function createService(form: FormData) {
  await admin();
  const name = String(form.get('name') ?? '').trim();
  if (!name) return;
  const shortName = String(form.get('shortName') ?? '').trim() || name.split(' ')[0];
  const [service] = await db.insert(services).values({ name, shortName, billingDefault: (form.get('billing') as Billing) || 'mensal', spaceId: Number(form.get('spaceId')) || null }).returning();
  await db.insert(projectTemplates).values({ serviceId: service.id, audience: 'responsavel', name: `Rotina de ${shortName}` });
  revalidatePath('/', 'layout');
  redirect(`/ajustes/servicos/${service.id}`);
}

export async function updateService(serviceId: number, patch: { name?: string; shortName?: string; spaceId?: number | null; billingDefault?: Billing; active?: boolean }): Promise<Result> {
  await admin();
  if (patch.name !== undefined && !patch.name.trim()) return { ok: false, error: 'O nome não pode ficar vazio.' };
  await db.update(services).set(patch).where(eq(services.id, serviceId));
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function createRoutine(serviceId: number, audience: RoutineAudience): Promise<Result> {
  await admin();
  const [service] = await db.select().from(services).where(eq(services.id, serviceId));
  const exists = await db.select({ id: projectTemplates.id }).from(projectTemplates).where(and(eq(projectTemplates.serviceId, serviceId), eq(projectTemplates.audience, audience)));
  if (exists.length) return { ok: false, error: 'Este serviço já tem essa rotina.' };
  await db.insert(projectTemplates).values({ serviceId, audience, name: audience === 'gestor' ? `Acompanhamento do gestor · ${service.shortName}` : `Rotina de ${service.shortName}` });
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

export async function deleteRoutine(routineId: number): Promise<Result> {
  await admin();
  const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).innerJoin(templateSteps, eq(templateSteps.id, tasks.templateStepId)).where(eq(templateSteps.templateId, routineId));
  if (used.n) return { ok: false, error: 'Esta rotina já gerou tarefas em clientes. Esvazie os passos em vez de apagar.' };
  await db.delete(projectTemplates).where(eq(projectTemplates.id, routineId));
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

export async function renameRoutine(routineId: number, name: string): Promise<Result> {
  await admin();
  await db.update(projectTemplates).set({ name: name.trim() || 'Rotina' }).where(eq(projectTemplates.id, routineId));
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

async function renumber(routineId: number) {
  const steps = await db.select({ id: templateSteps.id }).from(templateSteps).where(eq(templateSteps.templateId, routineId)).orderBy(asc(templateSteps.position), asc(templateSteps.id));
  for (const [i, st] of steps.entries()) await db.update(templateSteps).set({ position: i }).where(eq(templateSteps.id, st.id));
}

const DEFAULT_TITLE: Record<StepKind, string> = { passo: 'Novo passo', decisao: 'Pergunta de sim ou não?', repetir: 'Próximo ciclo' };

export async function addStep(routineId: number, afterPosition: number, kind: StepKind): Promise<Result> {
  await admin();
  const [type] = await db.select().from(taskTypes).where(eq(taskTypes.name, kind === 'decisao' ? 'Decisão' : 'Tarefa'));
  await db.update(templateSteps).set({ position: sql`${templateSteps.position} + 1` }).where(and(eq(templateSteps.templateId, routineId), sql`${templateSteps.position} > ${afterPosition}`));
  const [first] = await db.select({ id: templateSteps.id }).from(templateSteps).where(eq(templateSteps.templateId, routineId)).orderBy(asc(templateSteps.position)).limit(1);
  await db.insert(templateSteps).values({ templateId: routineId, position: afterPosition + 1, kind, taskTypeId: kind === 'repetir' ? null : type?.id, title: DEFAULT_TITLE[kind], delayDays: kind === 'repetir' ? 30 : 2, jumpToStepId: kind === 'repetir' ? first?.id ?? null : null });
  await renumber(routineId);
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

export async function updateStep(stepId: number, patch: { title?: string; delayDays?: number; taskTypeId?: number | null; assignee?: 'titular' | 'pessoa'; assigneeId?: number | null; jumpToStepId?: number | null; endsOnboarding?: boolean; checklist?: Array<{ text: string; required: boolean }> }): Promise<Result> {
  await admin();
  if (patch.title !== undefined && !patch.title.trim()) return { ok: false, error: 'Dê um nome ao passo.' };
  if (patch.delayDays !== undefined && (patch.delayDays < 0 || patch.delayDays > 365)) return { ok: false, error: 'Prazo entre 0 e 365 dias.' };
  await db.update(templateSteps).set(patch).where(eq(templateSteps.id, stepId));
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

export async function moveStep(stepId: number, dir: -1 | 1): Promise<Result> {
  await admin();
  const [step] = await db.select().from(templateSteps).where(eq(templateSteps.id, stepId));
  const [other] = await db.select().from(templateSteps).where(and(eq(templateSteps.templateId, step.templateId), eq(templateSteps.position, step.position + dir)));
  if (!other) return { ok: true };
  await db.update(templateSteps).set({ position: other.position }).where(eq(templateSteps.id, step.id));
  await db.update(templateSteps).set({ position: step.position }).where(eq(templateSteps.id, other.id));
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

export async function deleteStep(stepId: number): Promise<Result> {
  await admin();
  const [step] = await db.select().from(templateSteps).where(eq(templateSteps.id, stepId));
  if (!step) return { ok: true };
  // Tarefas já criadas continuam; só perdem o vínculo com o passo.
  await db.update(tasks).set({ templateStepId: null }).where(eq(tasks.templateStepId, stepId));
  await db.update(templateSteps).set({ jumpToStepId: null }).where(eq(templateSteps.jumpToStepId, stepId));
  await db.delete(templateSteps).where(eq(templateSteps.id, stepId));
  await renumber(step.templateId);
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}
