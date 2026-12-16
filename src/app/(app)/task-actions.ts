'use server';

import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import {
  auditLog,
  checklistItems,
  comments,
  mentions,
  notifications,
  pages,
  people,
  projectTemplates,
  projects,
  statuses,
  taskBlocks,
  taskDependencies,
  tasks,
  taxonomyValues,
  templateSteps,
  type Doc,
  type EntityType,
} from '@/db/schema';
import { canSeePage, visibleProjectIds } from '@/lib/access';
import { addDays, daysBetween, todayISO, workday } from '@/lib/format';
import { advanceRoutine } from '@/lib/routine-engine';
import { getMe, type Me } from '@/lib/session';
import { deliveryBlocker } from '@/lib/deliveries';

type Result = { ok: true } | { ok: false; error: string };

async function guard(me: Me, taskId: number) {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  if (!task) throw new Error('Tarefa não encontrada.');
  const visible = await visibleProjectIds(me);
  if (visible !== 'all' && !visible.includes(task.projectId)) throw new Error('Sem acesso a esta tarefa.');
  return task;
}

const audit = (me: Me, entityType: EntityType, entityId: number, field: string, before: unknown, after: unknown) =>
  db.insert(auditLog).values({ entityType, entityId, field, before: before as never, after: after as never, actorId: me.id, origin: 'humano' });

/** Menções do documento viram linhas: é o que alimenta backlinks e grafo. */
export async function syncMentions(sourceType: EntityType, sourceId: number, doc: Doc | null) {
  const found = new Set<string>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const n = node as { type?: string; attrs?: { id?: string }; content?: unknown[] };
    if (n.type === 'mention' && n.attrs?.id) found.add(n.attrs.id);
    n.content?.forEach(walk);
  };
  walk(doc);
  await db.delete(mentions).where(and(eq(mentions.sourceType, sourceType), eq(mentions.sourceId, sourceId)));
  const rows = [...found].map((id) => {
    const [targetType, targetId] = id.split(':');
    return { sourceType, sourceId, targetType: targetType as EntityType, targetId: Number(targetId) };
  });
  if (rows.length) await db.insert(mentions).values(rows);
}

/** Arrastar no quadro: muda o status e a ordem na coluna. */
export async function moveTask(taskId: number, statusId: number, beforeTaskId: number | null): Promise<Result> {
  const me = await getMe();
  const task = await guard(me, taskId);
  const [status] = await db.select().from(statuses).where(eq(statuses.id, statusId));
  if (!status) return { ok: false, error: 'Status inválido.' };
  if (status.category === 'concluido') {
    const blocker = await completionBlocker(taskId);
    if (blocker) return { ok: false, error: blocker };
  }
  let rank = 0;
  if (beforeTaskId) {
    const [before] = await db.select({ rank: tasks.rank }).from(tasks).where(eq(tasks.id, beforeTaskId));
    rank = (before?.rank ?? 0) - 1;
  } else {
    const [max] = await db.select({ r: sql<number>`coalesce(max(${tasks.rank}), 0)::int` }).from(tasks).where(eq(tasks.statusId, statusId));
    rank = max.r + 1;
  }
  await db
    .update(tasks)
    .set({
      statusId,
      rank,
      revision: sql`${tasks.revision} + 1`,
      completedAt: status.category === 'concluido' ? new Date() : null,
      completedById: status.category === 'concluido' ? me.id : null,
    })
    .where(eq(tasks.id, taskId));
  if (task.statusId !== statusId) await audit(me, 'tarefa', taskId, 'status', task.statusId, statusId);
  if (status.category === 'concluido') {
    await releaseSuccessors(me, taskId);
    // A rotina anda sozinha: cria o próximo passo (ou o próximo ciclo).
    await advanceRoutine(db, taskId, me.id, todayISO());
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** O que impede concluir: item obrigatório aberto ou bloqueio aberto. */
async function completionBlocker(taskId: number): Promise<string | null> {
  const [decision] = await db.select({ kind: templateSteps.kind, answer: tasks.answer }).from(tasks).innerJoin(templateSteps, eq(templateSteps.id, tasks.templateStepId)).where(eq(tasks.id, taskId));
  if (decision?.kind === 'decisao' && !decision.answer) return 'Esta é uma decisão da rotina. Abra a tarefa e responda sim ou não.';
  return (await checklistOrBlock(taskId)) ?? deliveryBlocker(taskId);
}

async function checklistOrBlock(taskId: number): Promise<string | null> {
  const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(checklistItems).where(and(eq(checklistItems.taskId, taskId), eq(checklistItems.required, true), isNull(checklistItems.doneAt)));
  if (open.n) return open.n === 1 ? 'Falta um item obrigatório do checklist.' : `Faltam ${open.n} itens obrigatórios do checklist.`;
  const [block] = await db.select({ id: taskBlocks.id }).from(taskBlocks).where(and(eq(taskBlocks.taskId, taskId), isNull(taskBlocks.resolvedAt)));
  if (block) return 'A tarefa está bloqueada. Resolva o bloqueio antes de concluir.';
  return null;
}

/**
 * Concluir libera as sucessoras: o prazo de cada uma passa a contar da
 * conclusão real, com o atraso definido na dependência.
 */
async function releaseSuccessors(me: Me, taskId: number) {
  // A sucessora direta conta da conclusão de hoje; as seguintes, ainda abertas,
  // andam junto em cascata a partir do novo prazo da anterior.
  const queue: Array<{ id: number; base: string; direct: boolean }> = [{ id: taskId, base: todayISO(), direct: true }];
  const seen = new Set<number>();
  while (queue.length) {
    const { id, base, direct } = queue.shift()!;
    const next = await db
      .select({ id: tasks.id, lag: taskDependencies.lagDays, dueOn: tasks.dueOn, category: statuses.category })
      .from(taskDependencies)
      .innerJoin(tasks, eq(tasks.id, taskDependencies.afterId))
      .innerJoin(statuses, eq(statuses.id, tasks.statusId))
      .where(eq(taskDependencies.beforeId, id));
    for (const t of next) {
      if (seen.has(t.id) || t.category === 'concluido' || t.category === 'cancelado') continue;
      seen.add(t.id);
      const dueOn = workday(addDays(base, t.lag));
      if (dueOn !== t.dueOn) {
        await db.update(tasks).set(direct ? { dueOn, startOn: base } : { dueOn }).where(eq(tasks.id, t.id));
        await audit(me, 'tarefa', t.id, direct ? 'liberada' : 'dueOn', t.dueOn, dueOn);
      }
      queue.push({ id: t.id, base: dueOn, direct: false });
    }
  }
}

const EDITABLE = ['title', 'statusId', 'assigneeId', 'priorityId', 'dueOn', 'startOn'] as const;
type Editable = (typeof EDITABLE)[number];

export async function updateTask(taskId: number, field: Editable, value: string | number | null): Promise<Result & { moved?: number }> {
  if (!EDITABLE.includes(field)) return { ok: false, error: 'Campo não editável.' };
  if (field === 'statusId') return moveTask(taskId, Number(value), null);
  const me = await getMe();
  const task = await guard(me, taskId);
  if (field === 'title' && !String(value ?? '').trim()) return { ok: false, error: 'O título não pode ficar vazio.' };
  const clean = value === '' ? null : value;
  if (field === 'dueOn' && clean !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(clean))) return { ok: false, error: 'Prazo inválido.' };
  await db.update(tasks).set({ [field]: clean, revision: sql`${tasks.revision} + 1` }).where(eq(tasks.id, taskId));
  await audit(me, 'tarefa', taskId, field, task[field], clean);
  let moved = 0;
  if (field === 'dueOn' && task.dueOn && clean) moved = await shiftSuccessors(me, taskId, daysBetween(task.dueOn, String(clean)));
  if (field === 'assigneeId' && clean && clean !== me.id) {
    await db.insert(notifications).values({ personId: Number(clean), event: 'atribuicao', entityType: 'tarefa', entityId: taskId, title: `${me.name} atribuiu a você ${task.title}`, actorId: me.id });
  }
  revalidatePath('/', 'layout');
  return { ok: true, moved };
}

/**
 * Adiou ou adiantou um passo: os passos seguintes ainda abertos andam o mesmo
 * tanto, em cascata, para a rotina não ficar com prazo antes do passo anterior.
 * Os passos que ainda não nasceram já contam da conclusão real.
 */
async function shiftSuccessors(me: Me, taskId: number, delta: number) {
  if (!delta) return 0;
  const seen = new Set<number>([taskId]);
  const queue = [taskId];
  while (queue.length) {
    const id = queue.shift()!;
    const next = await db
      .select({ id: tasks.id, dueOn: tasks.dueOn, startOn: tasks.startOn, category: statuses.category })
      .from(taskDependencies)
      .innerJoin(tasks, eq(tasks.id, taskDependencies.afterId))
      .innerJoin(statuses, eq(statuses.id, tasks.statusId))
      .where(eq(taskDependencies.beforeId, id));
    for (const t of next) {
      if (seen.has(t.id) || t.category === 'concluido' || t.category === 'cancelado') continue;
      seen.add(t.id);
      queue.push(t.id);
      if (!t.dueOn) continue;
      const dueOn = workday(addDays(t.dueOn, delta));
      await db.update(tasks).set({ dueOn, ...(t.startOn ? { startOn: addDays(t.startOn, delta) } : {}), revision: sql`${tasks.revision} + 1` }).where(eq(tasks.id, t.id));
      await audit(me, 'tarefa', t.id, 'dueOn', t.dueOn, dueOn);
    }
  }
  // A rotina do gestor no mesmo serviço acompanha a do responsável: o que ele
  // conferiria depois deste passo anda junto, senão ele cobra um kickoff que nem aconteceu.
  const [moved] = await db.select({ projectId: tasks.projectId, stepId: tasks.templateStepId, dueOn: tasks.dueOn }).from(tasks).where(eq(tasks.id, taskId));
  const oldDue = moved?.dueOn ? addDays(moved.dueOn, -delta) : null;
  // Só nesse sentido: adiar o gestor não mexe no responsável. Passo que espera outra rotina já conta da hora certa.
  if (moved?.stepId && oldDue) {
    const others = await db
      .select({ id: tasks.id, dueOn: tasks.dueOn, startOn: tasks.startOn })
      .from(tasks)
      .innerJoin(statuses, eq(statuses.id, tasks.statusId))
      .innerJoin(templateSteps, eq(templateSteps.id, tasks.templateStepId))
      .innerJoin(projectTemplates, eq(projectTemplates.id, templateSteps.templateId))
      .where(and(
        eq(tasks.projectId, moved.projectId),
        sql`${statuses.category} not in ('concluido', 'cancelado')`,
        sql`${tasks.dueOn} >= ${oldDue}`,
        eq(projectTemplates.audience, 'gestor'),
        isNull(templateSteps.waitForStepId),
        sql`(select r.audience from template_steps x join project_templates r on r.id = x.template_id where x.id = ${moved.stepId}) = 'responsavel'`,
      ));
    for (const t of others) {
      if (seen.has(t.id) || !t.dueOn) continue;
      seen.add(t.id);
      const dueOn = workday(addDays(t.dueOn, delta));
      await db.update(tasks).set({ dueOn, ...(t.startOn ? { startOn: addDays(t.startOn, delta) } : {}), revision: sql`${tasks.revision} + 1` }).where(eq(tasks.id, t.id));
      await audit(me, 'tarefa', t.id, 'dueOn', t.dueOn, dueOn);
    }
  }
  return seen.size - 1;
}

export async function saveTaskDescription(taskId: number, doc: Doc): Promise<Result> {
  const me = await getMe();
  await guard(me, taskId);
  await db.update(tasks).set({ description: doc }).where(eq(tasks.id, taskId));
  await syncMentions('tarefa', taskId, doc);
  return { ok: true };
}

/** Decisão da rotina: grava a resposta, conclui e a rotina segue pelo caminho certo. */
export async function answerDecision(taskId: number, answer: 'sim' | 'nao'): Promise<Result> {
  const me = await getMe();
  const task = await guard(me, taskId);
  // Responder conclui a decisão: o que impediria concluir impede responder, para não ficar respondida e aberta.
  const blocker = await checklistOrBlock(taskId);
  if (blocker) return { ok: false, error: blocker };
  // Só quem grava a resposta primeiro segue; a segunda chamada simultânea para aqui.
  const won = task.answer ? [] : await db.update(tasks).set({ answer }).where(and(eq(tasks.id, taskId), isNull(tasks.answer))).returning({ id: tasks.id });
  if (!won.length) return { ok: false, error: 'Esta decisão já foi respondida.' };
  await audit(me, 'tarefa', taskId, 'resposta', null, answer === 'sim' ? 'Sim' : 'Não');
  return completeTask(taskId);
}

export async function startTask(taskId: number): Promise<Result> {
  const [status] = await db.select().from(statuses).where(eq(statuses.category, 'em_andamento')).orderBy(asc(statuses.position)).limit(1);
  return moveTask(taskId, status.id, null);
}

export async function completeTask(taskId: number): Promise<Result> {
  const [status] = await db.select().from(statuses).where(eq(statuses.category, 'concluido')).limit(1);
  return moveTask(taskId, status.id, null);
}

export async function toggleCheck(itemId: number, done: boolean): Promise<Result> {
  const me = await getMe();
  const [item] = await db.select().from(checklistItems).where(eq(checklistItems.id, itemId));
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  await guard(me, item.taskId);
  await db.update(checklistItems).set({ doneAt: done ? new Date() : null, doneById: done ? me.id : null }).where(eq(checklistItems.id, itemId));
  await audit(me, 'tarefa', item.taskId, done ? 'checklist_feito' : 'checklist_desfeito', null, item.text);
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function addCheck(taskId: number, text: string, required: boolean): Promise<Result> {
  const me = await getMe();
  await guard(me, taskId);
  if (!text.trim()) return { ok: false, error: 'Escreva o item.' };
  const [max] = await db.select({ p: sql<number>`coalesce(max(${checklistItems.position}), -1)::int` }).from(checklistItems).where(eq(checklistItems.taskId, taskId));
  await db.insert(checklistItems).values({ taskId, text: text.trim(), required, position: max.p + 1 });
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Apaga um comentário próprio. */
export async function deleteComment(commentId: number): Promise<Result> {
  const me = await getMe();
  const [row] = await db.select().from(comments).where(eq(comments.id, commentId));
  if (!row || row.authorId !== me.id) return { ok: false, error: 'Só quem escreveu apaga o comentário.' };
  await db.delete(comments).where(eq(comments.id, commentId));
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Comentário com @Nome avisa a pessoa na Caixa de entrada. */
export async function addComment(taskId: number, body: string): Promise<Result> {
  const me = await getMe();
  const task = await guard(me, taskId);
  if (!body.trim()) return { ok: false, error: 'Escreva o comentário.' };
  await db.insert(comments).values({ entityType: 'tarefa', entityId: taskId, authorId: me.id, body: body.trim() });
  const everyone = await db.select({ id: people.id, name: people.name }).from(people);
  const mentioned = everyone.filter((p) => p.id !== me.id && body.toLowerCase().includes(`@${p.name.split(' ')[0].toLowerCase()}`));
  const notify = new Set<number>(mentioned.map((p) => p.id));
  if (task.assigneeId && task.assigneeId !== me.id) notify.add(task.assigneeId);
  for (const personId of notify) {
    await db.insert(notifications).values({ personId, event: mentioned.some((p) => p.id === personId) ? 'mencao' : 'comentario', entityType: 'tarefa', entityId: taskId, title: `${me.name} comentou em ${task.title}`, actorId: me.id });
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function blockTask(taskId: number, reasonId: number, waitingOn: 'cliente' | 'interno' | 'terceiro', note: string): Promise<Result> {
  const me = await getMe();
  await guard(me, taskId);
  const [reason] = await db.select().from(taxonomyValues).where(and(eq(taxonomyValues.id, reasonId), eq(taxonomyValues.taxonomy, 'motivo_bloqueio')));
  if (!reason) return { ok: false, error: 'Escolha o motivo.' };
  await db.insert(taskBlocks).values({ taskId, reasonId, waitingOn, note: note.trim() || null, openedById: me.id });
  const [blocked] = await db.select().from(statuses).where(eq(statuses.category, 'bloqueado')).limit(1);
  if (blocked) await db.update(tasks).set({ statusId: blocked.id }).where(eq(tasks.id, taskId));
  await audit(me, 'tarefa', taskId, 'bloqueio', null, reason.label);
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function resolveBlock(blockId: number): Promise<Result> {
  const me = await getMe();
  const [block] = await db.select().from(taskBlocks).where(eq(taskBlocks.id, blockId));
  if (!block) return { ok: false, error: 'Bloqueio não encontrado.' };
  await guard(me, block.taskId);
  await db.update(taskBlocks).set({ resolvedAt: new Date() }).where(eq(taskBlocks.id, blockId));
  const [doing] = await db.select().from(statuses).where(eq(statuses.category, 'em_andamento')).orderBy(asc(statuses.position)).limit(1);
  await db.update(tasks).set({ statusId: doing.id }).where(eq(tasks.id, block.taskId));
  await audit(me, 'tarefa', block.taskId, 'bloqueio_resolvido', null, null);
  // O tempo esperando o outro lado não vira atraso de quem executa: o prazo que já
  // passou anda os dias de bloqueio (e a rotina junto), sem ficar antes de hoje.
  const today = todayISO();
  const [task] = await db.select({ dueOn: tasks.dueOn }).from(tasks).where(eq(tasks.id, block.taskId));
  const waited = daysBetween(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(block.openedAt), today);
  if (task?.dueOn && task.dueOn < today && waited > 0) {
    const next = addDays(task.dueOn, waited);
    await updateTask(block.taskId, 'dueOn', next < today ? today : next);
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Criação rápida: título, projeto e, opcionalmente, status e prazo. */
/** Onde uma tarefa nova pode morar: os projetos ativos que a pessoa enxerga. */
export async function taskTargets(): Promise<Array<{ id: number; name: string }>> {
  const me = await getMe();
  const visible = await visibleProjectIds(me);
  if (visible !== 'all' && !visible.length) return [];
  return db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.status, 'ativo'), visible === 'all' ? undefined : inArray(projects.id, visible)))
    .orderBy(asc(projects.name));
}

export async function createTask(input: { projectId: number; title: string; statusId?: number; due?: string | null; typeId?: number; forMe?: boolean }): Promise<Result & { id?: number }> {
  const me = await getMe();
  const visible = await visibleProjectIds(me);
  if (visible !== 'all' && !visible.includes(input.projectId)) return { ok: false, error: 'Sem acesso a este projeto.' };
  if (!input.title.trim()) return { ok: false, error: 'Escreva o título.' };
  if (input.due && !/^\d{4}-\d{2}-\d{2}$/.test(input.due)) return { ok: false, error: 'Prazo inválido.' };
  const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId));
  if (!project) return { ok: false, error: 'Escolha onde a tarefa fica.' };
  const [first] = await db.select().from(statuses).orderBy(asc(statuses.position)).limit(1);
  const typeId = input.typeId ?? (await db.query.taskTypes.findFirst({ where: (t, { eq: e }) => e(t.name, 'Tarefa interna') }))?.id ?? 1;
  const [row] = await db
    .insert(tasks)
    .values({ projectId: input.projectId, title: input.title.trim(), statusId: input.statusId ?? first.id, typeId, assigneeId: input.forMe ? me.id : (project?.ownerId ?? me.id), dueOn: input.due || null, createdById: me.id, origin: 'pessoa', rank: -Date.now() % 100000 })
    .returning({ id: tasks.id });
  await audit(me, 'tarefa', row.id, 'criada', null, input.title.trim());
  revalidatePath('/', 'layout');
  return { ok: true, id: row.id };
}

export async function markRead(notificationId?: number) {
  const me = await getMe();
  const { notifications: n } = await import('@/db/schema');
  await db.update(n).set({ readAt: new Date() }).where(and(eq(n.personId, me.id), notificationId ? eq(n.id, notificationId) : isNull(n.readAt)));
  revalidatePath('/', 'layout');
}

export async function savePage(pageId: number, doc: Doc, title?: string): Promise<Result> {
  const me = await getMe();
  const [page] = await db.select().from(pages).where(eq(pages.id, pageId));
  if (!page || !(await canSeePage(me, pageId))) return { ok: false, error: 'Página não encontrada.' };
  await db
    .update(pages)
    .set({ content: doc, ...(title !== undefined ? { title: title.trim() || 'Sem título' } : {}), updatedAt: new Date(), updatedById: me.id, revision: sql`${pages.revision} + 1` })
    .where(eq(pages.id, pageId));
  await syncMentions('pagina', pageId, doc);
  return { ok: true };
}

export async function renamePage(pageId: number, title: string): Promise<Result> {
  const me = await getMe();
  if (!(await canSeePage(me, pageId))) return { ok: false, error: 'Página não encontrada.' };
  await db.update(pages).set({ title: title.trim() || 'Sem título', updatedAt: new Date(), updatedById: me.id }).where(eq(pages.id, pageId));
  revalidatePath('/', 'layout');
  return { ok: true };
}


