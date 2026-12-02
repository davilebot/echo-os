'use server';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { auditLog, departments, memberships, people, projects, projectTemplates, roles, services, statuses, tasks, templateSteps } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { todayISO } from '@/lib/format';
import { getMe } from '@/lib/session';

type Result = { ok: true } | { ok: false; error: string };

/** Lugar da pessoa no organograma: papel (acesso), time, cargo e gestor. */
export async function updatePerson(personId: number, input: { roleId?: number; departmentId?: number; title?: string; supervisorId?: number | null }): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria mexe no organograma.' };
  const [person] = await db.select().from(people).where(eq(people.id, personId));
  if (!person) return { ok: false, error: 'Pessoa não encontrada.' };

  if (input.roleId !== undefined) {
    const [role] = await db.select().from(roles).where(eq(roles.id, input.roleId));
    if (!role) return { ok: false, error: 'Papel inválido.' };
    if (personId === me.id && role.key !== 'diretoria') return { ok: false, error: 'Você não pode tirar o seu próprio acesso de diretoria.' };
    await db.update(people).set({ roleId: input.roleId }).where(eq(people.id, personId));
  }

  const [current] = await db.select().from(memberships).where(and(eq(memberships.personId, personId), isNull(memberships.endOn))).limit(1);
  const next = {
    departmentId: input.departmentId ?? current?.departmentId,
    title: input.title !== undefined ? input.title.trim() || null : (current?.title ?? null),
    supervisorId: input.supervisorId !== undefined ? input.supervisorId : (current?.supervisorId ?? null),
  };
  if (input.departmentId !== undefined || input.title !== undefined || input.supervisorId !== undefined) {
    if (!next.departmentId) return { ok: false, error: 'Escolha o time da pessoa.' };
    const [dep] = await db.select({ id: departments.id }).from(departments).where(eq(departments.id, next.departmentId));
    if (!dep) return { ok: false, error: 'Time inválido.' };
    if (next.supervisorId) {
      if (next.supervisorId === personId) return { ok: false, error: 'A pessoa não pode ser gestora de si mesma.' };
      // Sem ciclo: subindo a partir do novo gestor, não pode passar pela pessoa.
      const chain = await db.select({ personId: memberships.personId, supervisorId: memberships.supervisorId }).from(memberships).where(isNull(memberships.endOn));
      const up = new Map(chain.map((c) => [c.personId, c.supervisorId]));
      for (let at: number | null | undefined = next.supervisorId, n = 0; at && n < 50; at = up.get(at), n++) {
        if (at === personId) return { ok: false, error: 'Isso fecharia um ciclo: essa pessoa já está abaixo de quem você escolheu.' };
      }
    }
    const today = todayISO();
    const moved = !current || current.departmentId !== next.departmentId || current.supervisorId !== next.supervisorId;
    if (current && (!moved || current.startOn >= today)) {
      await db.update(memberships).set(next as typeof current).where(eq(memberships.id, current.id));
    } else {
      // Mudou de time ou de gestor: fecha o vínculo anterior e abre outro, para guardar o histórico.
      if (current) await db.update(memberships).set({ endOn: today }).where(eq(memberships.id, current.id));
      await db.insert(memberships).values({ personId, departmentId: next.departmentId, title: next.title, supervisorId: next.supervisorId, startOn: today });
    }
    if (current && current.supervisorId !== next.supervisorId) await moveGestorTasks(personId, current.supervisorId, next.supervisorId);
    await db.insert(auditLog).values({ entityType: 'pessoa', entityId: personId, field: 'organograma', before: current ? ({ departmentId: current.departmentId, supervisorId: current.supervisorId, title: current.title } as never) : null, after: next as never, actorId: me.id });
  }
  revalidatePath('/ajustes/equipe');
  return { ok: true };
}

/**
 * Trocou o gestor: as tarefas abertas da rotina do gestor, nos serviços que
 * essa pessoa cuida, passam para o novo gestor. As próximas já nascem com ele.
 */
async function moveGestorTasks(personId: number, from: number | null, to: number | null) {
  const open = await db
    .select({ id: tasks.id })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(statuses, eq(statuses.id, tasks.statusId))
    .innerJoin(templateSteps, eq(templateSteps.id, tasks.templateStepId))
    .innerJoin(projectTemplates, eq(projectTemplates.id, templateSteps.templateId))
    .where(and(eq(projects.ownerId, personId), eq(projectTemplates.audience, 'gestor'), sql`${statuses.category} not in ('concluido','cancelado')`, from ? eq(tasks.assigneeId, from) : isNull(tasks.assigneeId)));
  if (open.length) await db.update(tasks).set({ assigneeId: to }).where(inArray(tasks.id, open.map((t) => t.id)));
}

/** Cria um time. */
export async function createTeam(name: string): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria mexe no organograma.' };
  const clean = name.trim();
  if (!clean) return { ok: false, error: 'Dê um nome para o time.' };
  const [dup] = await db.select({ id: departments.id }).from(departments).where(sql`lower(${departments.name}) = lower(${clean})`);
  if (dup) return { ok: false, error: 'Já existe um time com esse nome.' };
  await db.insert(departments).values({ name: clean });
  revalidatePath('/ajustes/equipe');
  return { ok: true };
}

/** Renomeia o time ou troca quem lidera. */
export async function updateTeam(id: number, input: { name?: string; leadId?: number | null }): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria mexe no organograma.' };
  if (input.name !== undefined && !input.name.trim()) return { ok: false, error: 'O time precisa de um nome.' };
  await db.update(departments).set({ ...(input.name !== undefined ? { name: input.name.trim() } : {}), ...(input.leadId !== undefined ? { leadId: input.leadId } : {}) }).where(eq(departments.id, id));
  revalidatePath('/ajustes/equipe');
  return { ok: true };
}

/** Apaga um time vazio. */
export async function deleteTeam(id: number): Promise<Result> {
  const me = await getMe();
  if (!canConfigure(me)) return { ok: false, error: 'Só a diretoria mexe no organograma.' };
  const [used] = await db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.departmentId, id), isNull(memberships.endOn))).limit(1);
  if (used) return { ok: false, error: 'Tire as pessoas do time antes de apagar.' };
  const [hist] = await db.select({ id: memberships.id }).from(memberships).where(eq(memberships.departmentId, id)).limit(1);
  if (hist) return { ok: false, error: 'Esse time já teve gente e fica no histórico. Pode renomear, mas não apagar.' };
  const [svc] = await db.select({ id: services.id }).from(services).where(eq(services.departmentId, id)).limit(1);
  if (svc) return { ok: false, error: 'Há serviços ligados a esse time. Pode renomear, mas não apagar.' };
  await db.delete(departments).where(eq(departments.id, id));
  revalidatePath('/ajustes/equipe');
  return { ok: true };
}
