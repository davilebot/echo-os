import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { saveContact, updateCompany } from '@/app/(app)/company-actions';
import { completeTask, createTask, taskTargets, updateTask } from '@/app/(app)/task-actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { addDays, workday } from '@/lib/format';
import { DAVI, LUIZ, actAs } from '../support/actor';
import { newClient, tasksOf } from '../support/factory';

const dueOf = async (id: number) => (await db.select({ d: s.tasks.dueOn }).from(s.tasks).where(eq(s.tasks.id, id)))[0].d!;

describe('uso do dia a dia', () => {
  it('adiar um passo da rotina empurra os passos seguintes o mesmo tanto', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 1_000_00 }] });
    const tasks = await tasksOf(accountId);
    const kickoff = tasks.find((t) => t.title === 'Fazer o kickoff com o cliente')!;
    const icp = tasks.find((t) => t.title === 'Montar o ICP e mandar para aprovação')!;
    const approved = tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!;
    const check = tasks.find((t) => t.title === 'Conferir se o kickoff aconteceu')!;
    const [icpBefore, approvedBefore, checkBefore] = [await dueOf(icp.id), await dueOf(approved.id), await dueOf(check.id)];

    const result = await updateTask(kickoff.id, 'dueOn', addDays(await dueOf(kickoff.id), 7));
    // Os 2 passos seguintes e a conferência do gestor. A revisão da primeira entrega ainda nem existe: espera a entrega.
    expect(result).toMatchObject({ ok: true, moved: 3 });
    // Andam o mesmo tanto e, se cair em fim de semana ou feriado, vão para o próximo dia útil.
    expect(await dueOf(check.id)).toBe(workday(addDays(checkBefore!, 7)));
    expect(await dueOf(icp.id)).toBe(workday(addDays(icpBefore, 7)));
    const approvedMoved = await dueOf(approved.id);
    expect(approvedMoved).toBe(workday(addDays(approvedBefore, 7)));

    // Mexer no meio da rotina não mexe no que veio antes.
    await updateTask(icp.id, 'dueOn', addDays(await dueOf(icp.id), -2));
    expect(await dueOf(approved.id)).toBe(workday(addDays(approvedMoved, -2)));
  });

  it('adiar o passo do gestor não mexe na rotina do responsável', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 1_000_00 }] });
    const tasks = await tasksOf(accountId);
    const check = tasks.find((t) => t.title === 'Conferir se o kickoff aconteceu')!;
    const icp = tasks.find((t) => t.title === 'Montar o ICP e mandar para aprovação')!;
    const icpBefore = await dueOf(icp.id);
    await updateTask(check.id, 'dueOn', addDays((await dueOf(check.id))!, 7));
    expect(await dueOf(icp.id)).toBe(icpBefore);
  });

  it('tarefa avulsa fica com quem criou e conclui sem passar por iniciar', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 1_000_00 }] });
    const target = (await taskTargets()).find((p) => p.name.includes('Leads'))!;
    const created = await createTask({ projectId: target.id, title: 'Ligar para o cliente', due: '', forMe: true });
    expect(created.ok).toBe(true);
    const [row] = await db.select().from(s.tasks).where(eq(s.tasks.id, created.id!));
    expect(row.dueOn).toBeNull();
    const [me] = await db.select({ id: s.people.id }).from(s.people).where(eq(s.people.email, DAVI));
    expect(row.assigneeId).toBe(me.id);
    expect(await completeTask(created.id!)).toEqual({ ok: true });
    expect(accountId).toBeGreaterThan(0);
  });

  it('edita os dados do cliente e cadastra as pessoas dele', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 1_000_00 }] });
    const [luiz] = await db.select({ id: s.people.id }).from(s.people).where(eq(s.people.email, LUIZ));
    expect(await updateCompany(accountId, { tradeName: 'Nome Novo', legalName: '', cnpj: '', city: 'Recife', uf: 'pe', site: '', linkedin: '', segmentId: null, sizeId: null, originId: null, ownerId: luiz.id, custom: {} })).toEqual({ ok: true });
    const [acc] = await db.select({ org: s.organizations }).from(s.accounts).innerJoin(s.organizations, eq(s.organizations.id, s.accounts.organizationId)).where(eq(s.accounts.id, accountId));
    expect(acc.org).toMatchObject({ tradeName: 'Nome Novo', uf: 'PE' });

    expect(await saveContact(accountId, { id: null, name: 'Ana', title: 'Gerente', email: 'ana@', phone: '', linkedin: '', roles: [], primary: false, custom: {} })).toMatchObject({ ok: false });
    expect(await saveContact(accountId, { id: null, name: 'Ana', title: 'Gerente', email: 'ana@cliente.com', phone: '', linkedin: '', roles: ['decisor', 'qualquer' as never], primary: false, custom: {} })).toEqual({ ok: true });
    const links = await db.select().from(s.accountContacts).where(eq(s.accountContacts.accountId, accountId));
    expect(links.at(-1)).toMatchObject({ roles: ['decisor'] });
  });
});
