import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { recordDelivery } from '@/app/(app)/delivery-actions';
import { completeTask } from '@/app/(app)/task-actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { CARLA, DAVI, actAs } from '../support/actor';
import { checkAll, newClient, tasksOf } from '../support/factory';

describe('sessão de treinamento', () => {
  it('só conclui com a sessão registrada (data, tema, material) e encerra o onboarding', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: CARLA, services: [{ shortName: 'Treinamento', cents: 2_000_00 }] });
    await actAs(CARLA);
    const prep = (await tasksOf(accountId)).find((t) => t.title === 'Preparar a pauta com o cliente')!;
    await checkAll(prep.id);
    expect(await completeTask(prep.id)).toEqual({ ok: true });
    const session = (await tasksOf(accountId)).find((t) => t.title === 'Realizar a sessão de treinamento')!;

    const blocked = await completeTask(session.id);
    expect(blocked).toMatchObject({ ok: false });
    expect((blocked as { error: string }).error).toContain('sessão de treinamento');
    expect((await recordDelivery(session.id, { deliveredOn: '2026-12-02', quantity: null, link: '', companies: '' })).ok).toBe(false);
    expect(await recordDelivery(session.id, { deliveredOn: '2026-12-02', quantity: null, link: 'https://drive.exemplo/slides', companies: '', topic: 'Cadência de prospecção' })).toEqual({ ok: true });
    expect(await completeTask(session.id)).toEqual({ ok: true });

    const [d] = await db.select().from(s.deliveries).where(eq(s.deliveries.taskId, session.id));
    expect(d).toMatchObject({ topic: 'Cadência de prospecção', declaredQty: 1, deliveredOn: '2026-12-02' });
    const [project] = await db.select().from(s.projects).where(eq(s.projects.accountId, accountId));
    const [item] = await db.select().from(s.contractItems).where(eq(s.contractItems.id, project.contractItemId!));
    expect(item.phase).toBe('ongoing');
  });
});
