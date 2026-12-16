'use server';

import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { accounts, auditLog, contractChanges, contractItems, memberships, people, contracts, projectTemplates, projects, services, statuses, taskTypes, tasks, templateSteps, type Billing, type Cadence, type RoutineAudience, type StepKind } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { syncContractCharges } from '@/lib/finance';
import { todayISO } from '@/lib/format';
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
  const [account] = await db.select().from(accounts).where(eq(accounts.id, input.accountId));
  if (!account || (me.role !== 'diretoria' && account.ownerId !== me.id)) return { ok: false, error: 'Só a diretoria ou o dono da conta adiciona serviços ao contrato.' };
  if (input.ownerId) {
    const [person] = await db.select({ id: people.id }).from(people).where(and(eq(people.id, input.ownerId), eq(people.active, true)));
    if (!person) return { ok: false, error: 'Escolha uma pessoa ativa para cuidar do serviço.' };
  }
  if (!Number.isFinite(input.amountCents) || input.amountCents < 0) return { ok: false, error: 'Valor inválido. Use só números, como 1.500,00.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startOn)) return { ok: false, error: 'Escolha a data de início.' };
  const [contract] = await db.select().from(contracts).where(and(eq(contracts.accountId, input.accountId), eq(contracts.status, 'ativo'))).limit(1);
  if (!contract) return { ok: false, error: 'O cliente não tem contrato ativo.' };
  const [dup] = await db.select({ id: contractItems.id }).from(contractItems).where(and(eq(contractItems.contractId, contract.id), eq(contractItems.serviceId, input.serviceId), isNull(contractItems.endOn))).limit(1);
  if (dup) return { ok: false, error: 'Este serviço já está no contrato. Para mudar quem cuida, use o campo do próprio serviço.' };
  const [item] = await db.insert(contractItems).values({ contractId: contract.id, serviceId: input.serviceId, billing: input.billing, amountCents: input.amountCents, startOn: input.startOn, phase: 'onboarding' }).returning();
  const result = await provisionItem(db, item.id, me.id, input.ownerId);
  await db.insert(auditLog).values({ entityType: 'contrato', entityId: contract.id, field: 'servico_adicionado', after: input.serviceId as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true, projectId: result.projectId, created: result.tasks.length };
}

/** Volume combinado por ciclo (ex.: 100 empresas). Vazio tira a meta. */
export async function setItemVolume(itemId: number, volume: number | null): Promise<Result> {
  const me = await getMe();
  const [row] = await db.select({ ownerId: accounts.ownerId, accountId: accounts.id }).from(contractItems).innerJoin(contracts, eq(contracts.id, contractItems.contractId)).innerJoin(accounts, eq(accounts.id, contracts.accountId)).where(eq(contractItems.id, itemId));
  if (!row || (me.role !== 'diretoria' && row.ownerId !== me.id)) return { ok: false, error: 'Só a diretoria ou o dono da conta muda o contrato.' };
  if (volume !== null && (!Number.isInteger(volume) || volume < 1 || volume > 100_000)) return { ok: false, error: 'Volume por ciclo: um número inteiro a partir de 1.' };
  await db.update(contractItems).set({ volumePerCycle: volume }).where(eq(contractItems.id, itemId));
  await db.insert(auditLog).values({ entityType: 'conta', entityId: row.accountId, field: 'volume_ciclo', after: volume as never, actorId: me.id });
  revalidatePath(`/clientes/${row.accountId}`);
  return { ok: true };
}

/** Troca quem cuida do serviço nesta conta e passa as tarefas abertas para a pessoa. */
export async function setServiceOwner(projectId: number, ownerId: number): Promise<Result> {
  const me = await getMe();
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId));
  if (!project?.accountId) return { ok: false, error: 'Sem acesso.' };
  const [account] = await db.select().from(accounts).where(eq(accounts.id, project.accountId));
  if (me.role !== 'diretoria' && account.ownerId !== me.id) return { ok: false, error: 'Só a diretoria ou o dono da conta troca quem cuida do serviço.' };
  const [person] = await db.select({ id: people.id }).from(people).where(and(eq(people.id, ownerId), eq(people.active, true)));
  if (!person) return { ok: false, error: 'Pessoa inválida.' };
  // Tarefas abertas do serviço: as da rotina do gestor seguem o gestor do novo
  // responsável; as demais (rotina do responsável e avulsas) vão para a pessoa.
  const open = await db
    .select({ id: tasks.id, assigneeId: tasks.assigneeId, audience: projectTemplates.audience })
    .from(tasks)
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .leftJoin(templateSteps, eq(templateSteps.id, tasks.templateStepId))
    .leftJoin(projectTemplates, eq(projectTemplates.id, templateSteps.templateId))
    .where(and(eq(tasks.projectId, projectId), sql`${statuses.category} not in ('concluido','cancelado')`));
  const [membership] = await db.select({ supervisorId: memberships.supervisorId }).from(memberships).where(and(eq(memberships.personId, ownerId), isNull(memberships.endOn))).limit(1);
  const fromOwner = (t: (typeof open)[number]) => (project.ownerId ? t.assigneeId === project.ownerId : t.assigneeId === null);
  const mine = open.filter((t) => t.audience !== 'gestor' && fromOwner(t)).map((t) => t.id);
  const gestor = open.filter((t) => t.audience === 'gestor').map((t) => t.id);
  await db.update(projects).set({ ownerId }).where(eq(projects.id, projectId));
  if (mine.length) await db.update(tasks).set({ assigneeId: ownerId }).where(inArray(tasks.id, mine));
  if (gestor.length && membership?.supervisorId) await db.update(tasks).set({ assigneeId: membership.supervisorId }).where(inArray(tasks.id, gestor));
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
  const [type] = await db.select().from(taskTypes).where(eq(taskTypes.key, kind === 'decisao' ? 'decisao' : 'tarefa'));
  await db.update(templateSteps).set({ position: sql`${templateSteps.position} + 1` }).where(and(eq(templateSteps.templateId, routineId), sql`${templateSteps.position} > ${afterPosition}`));
  const [first] = await db.select({ id: templateSteps.id }).from(templateSteps).where(eq(templateSteps.templateId, routineId)).orderBy(asc(templateSteps.position)).limit(1);
  await db.insert(templateSteps).values({ templateId: routineId, position: afterPosition + 1, kind, taskTypeId: kind === 'repetir' ? null : type?.id, title: DEFAULT_TITLE[kind], delayDays: kind === 'repetir' ? 30 : 2, jumpToStepId: kind === 'repetir' ? first?.id ?? null : null });
  await renumber(routineId);
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

export async function updateStep(stepId: number, patch: { title?: string; delayDays?: number; taskTypeId?: number | null; assignee?: 'titular' | 'pessoa'; assigneeId?: number | null; jumpToStepId?: number | null; endsOnboarding?: boolean; checklist?: Array<{ text: string; required: boolean }>; parallel?: boolean; cadence?: Cadence; waitForStepId?: number | null; icpRole?: 'montar' | 'aprovar' | null }): Promise<Result> {
  await admin();
  if (patch.title !== undefined && !patch.title.trim()) return { ok: false, error: 'Dê um nome ao passo.' };
  if (patch.delayDays !== undefined && (patch.delayDays < 0 || patch.delayDays > 365)) return { ok: false, error: 'Prazo entre 0 e 365 dias.' };
  if (patch.cadence !== undefined && !['apos_conclusao', 'mesmo_dia', 'apos_primeira_entrega'].includes(patch.cadence)) return { ok: false, error: 'Cadência inválida.' };
  if (patch.jumpToStepId) {
    const both = await db.select({ templateId: templateSteps.templateId }).from(templateSteps).where(inArray(templateSteps.id, [stepId, patch.jumpToStepId]));
    if (both.length !== 2 || both[0].templateId !== both[1].templateId) return { ok: false, error: 'O destino precisa ser um passo desta rotina.' };
  }
  if (patch.icpRole !== undefined && patch.icpRole !== null && !['montar', 'aprovar'].includes(patch.icpRole)) return { ok: false, error: 'Ligação com o ICP inválida.' };
  if (patch.waitForStepId) {
    // Só vale esperar um passo de outra rotina do mesmo serviço.
    const rows = await db.select({ id: templateSteps.id, templateId: templateSteps.templateId, serviceId: projectTemplates.serviceId }).from(templateSteps).innerJoin(projectTemplates, eq(projectTemplates.id, templateSteps.templateId)).where(inArray(templateSteps.id, [stepId, patch.waitForStepId]));
    if (rows.length !== 2 || rows[0].templateId === rows[1].templateId || rows[0].serviceId !== rows[1].serviceId) return { ok: false, error: 'Escolha um passo da outra rotina deste serviço.' };
  }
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
  const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).innerJoin(statuses, eq(statuses.id, tasks.statusId)).where(and(eq(tasks.templateStepId, stepId), sql`${statuses.category} not in ('concluido','cancelado')`));
  if (open.n) return { ok: false, error: `Este passo está em andamento em ${open.n === 1 ? '1 cliente' : `${open.n} clientes`}. Conclua ou cancele essas tarefas antes de apagar.` };
  const [pointing] = await db.select({ title: templateSteps.title }).from(templateSteps).where(eq(templateSteps.jumpToStepId, stepId)).limit(1);
  if (pointing) return { ok: false, error: `Outro passo aponta para este ("${pointing.title}"). Mude o destino dele antes de apagar.` };
  // Tarefas já concluídas continuam; só perdem o vínculo com o passo.
  await db.update(tasks).set({ templateStepId: null }).where(eq(tasks.templateStepId, stepId));
  await db.update(templateSteps).set({ jumpToStepId: null }).where(eq(templateSteps.jumpToStepId, stepId));
  await db.delete(templateSteps).where(eq(templateSteps.id, stepId));
  await renumber(step.templateId);
  revalidatePath('/ajustes', 'layout');
  return { ok: true };
}

/**
 * Muda um serviço do contrato: novo valor a partir de um mês (fica no histórico
 * como reajuste e corrige as cobranças ainda não pagas desse mês em diante) ou
 * fim do serviço (as cobranças depois do fim são canceladas e as tarefas abertas
 * da rotina dele, também).
 */
export async function updateContractItem(itemId: number, input: { amountCents: number; effectiveOn: string; endOn: string; note: string }): Promise<Result> {
  const me = await getMe();
  const [row] = await db
    .select({ item: contractItems, ownerId: accounts.ownerId, accountId: accounts.id })
    .from(contractItems)
    .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
    .innerJoin(accounts, eq(accounts.id, contracts.accountId))
    .where(eq(contractItems.id, itemId));
  if (!row || (me.role !== 'diretoria' && row.ownerId !== me.id)) return { ok: false, error: 'Só a diretoria ou o dono da conta muda o contrato.' };
  const { item } = row;
  if (!Number.isFinite(input.amountCents) || input.amountCents < 0) return { ok: false, error: 'Valor inválido. Use só números, como 1.500,00.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveOn)) return { ok: false, error: 'Escolha a partir de quando vale o valor novo.' };
  if (input.endOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.endOn)) return { ok: false, error: 'Data de fim inválida.' };
  if (input.endOn && input.endOn < item.startOn) {
    // Fim antes do início é tirar do contrato (entrou por engano). Só sem nada recebido.
    const [paid] = await db.execute<{ n: number }>(sql`select count(*)::int as n from settlements s join ledger_entries e on e.id = s.entry_id where e.contract_item_id = ${itemId} and s.reversed_at is null`);
    if (paid?.n) return { ok: false, error: 'Este serviço já tem cobrança recebida. Encerre com uma data de fim em vez de tirar do contrato.' };
  }

  if (input.amountCents !== item.amountCents) {
    // O valor vale do mês escolhido em diante: a cobrança é mensal, então conta do primeiro dia do mês.
    const from = `${input.effectiveOn.slice(0, 7)}-01`;
    await db.insert(contractChanges).values({ contractId: item.contractId, itemId, kind: 'reajuste', effectiveOn: from, beforeCents: item.amountCents, afterCents: input.amountCents, note: input.note.trim() || null, authorId: me.id });
    await db.update(contractItems).set({ amountCents: input.amountCents }).where(eq(contractItems.id, itemId));
    await db.execute(sql`
      update ledger_entries e set amount_cents = ${input.amountCents}
      where e.contract_item_id = ${itemId} and e.origin = 'contrato' and e.canceled_at is null and e.accrual_month >= ${from}::date
        and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)`);
  }
  const endOn = input.endOn || null;
  if (endOn !== item.endOn) {
    await db.update(contractItems).set({ endOn, ...(endOn && (endOn <= todayISO() || endOn < item.startOn) ? { phase: 'encerrado' as const } : {}) }).where(eq(contractItems.id, itemId));
    // Serviço que já acabou (ou foi tirado) não conta mais como serviço ativo de ninguém.
    if (endOn && (endOn <= todayISO() || endOn < item.startOn)) await db.update(projects).set({ status: endOn < item.startOn ? 'arquivado' : 'concluido' }).where(eq(projects.contractItemId, itemId));
    if (endOn) {
      await db.insert(contractChanges).values({ contractId: item.contractId, itemId, kind: 'encerramento', effectiveOn: endOn, note: input.note.trim() || null, authorId: me.id });
      const [cancel] = await db.select({ id: statuses.id }).from(statuses).where(eq(statuses.category, 'cancelado')).limit(1);
      if (cancel) {
        await db.execute(sql`
          update tasks t set status_id = ${cancel.id}
          from projects p, statuses st
          where p.id = t.project_id and p.contract_item_id = ${itemId} and st.id = t.status_id
            and st.category not in ('concluido', 'cancelado') and (t.due_on is null or t.due_on > ${endOn}::date)`);
      }
    }
    await syncContractCharges(me.id);
  }
  await db.insert(auditLog).values({ entityType: 'contrato', entityId: item.contractId, field: 'servico_editado', before: { amountCents: item.amountCents, endOn: item.endOn } as never, after: { amountCents: input.amountCents, endOn } as never, actorId: me.id });
  revalidatePath('/', 'layout');
  return { ok: true };
}
