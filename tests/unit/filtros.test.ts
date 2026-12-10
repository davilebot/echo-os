import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '@/db';
import { memberships, people, permissions, roles } from '@/db/schema';
import { canSeeAccount, filterablePeople } from '@/lib/access';
import { CARLA, DAVI, LUIZ, actAs } from '../support/actor';
import { newClient } from '../support/factory';

describe('por quem dá para filtrar', () => {
  it('a diretoria filtra por qualquer pessoa ativa', async () => {
    const davi = await actAs(DAVI);
    const names = (await filterablePeople(davi)).map((p) => p.name);
    expect(names.length).toBeGreaterThanOrEqual(4);
  });

  it('o gestor filtra por si e por quem se reporta a ele hoje', async () => {
    const luiz = await actAs(LUIZ);
    expect((await filterablePeople(luiz)).map((p) => p.id)).toEqual([luiz.id]);

    const [carla] = await db.select().from(people).where(eq(people.email, CARLA));
    const [current] = await db.select().from(memberships).where(eq(memberships.personId, carla.id));
    await db.insert(memberships).values({ personId: carla.id, departmentId: current.departmentId, supervisorId: luiz.id });
    expect((await filterablePeople(luiz)).map((p) => p.id)).toEqual([luiz.id, carla.id]);

    await db.update(memberships).set({ endOn: '2020-01-01' }).where(eq(memberships.supervisorId, luiz.id));
    expect((await filterablePeople(luiz)).map((p) => p.id)).toEqual([luiz.id]);
  });
});

describe('alcance configurável do gestor', () => {
  it('o gestor vê o cliente de quem se reporta a ele, e deixa de ver se o alcance for só os seus', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: CARLA, services: [{ shortName: 'Treinamento', cents: 1_500_00 }] });
    const luiz = await actAs(LUIZ);
    expect(await canSeeAccount(luiz, accountId)).toBe(false);

    const [carla] = await db.select().from(people).where(eq(people.email, CARLA));
    await db.update(memberships).set({ supervisorId: luiz.id }).where(eq(memberships.personId, carla.id));
    expect(await canSeeAccount(luiz, accountId)).toBe(true);
    // O gestor também edita a conta de quem se reporta a ele (conta/editar da equipe).
    const { canEditAccount } = await import('@/lib/access');
    expect(await canEditAccount(luiz, accountId)).toBe(true);
    // Edição configurável por papel: só as próprias, e a da equipe deixa de ser editável.
    const [gestorRole] = await db.select().from(roles).where(eq(roles.key, 'gestor'));
    await db.update(permissions).set({ scope: 'proprio' }).where(eq(permissions.roleId, gestorRole.id));
    expect(await canEditAccount(luiz, accountId)).toBe(false);

    const [gestor] = await db.select().from(roles).where(eq(roles.key, 'gestor'));
    await db.update(permissions).set({ scope: 'proprio' }).where(eq(permissions.roleId, gestor.id));
    expect(await canSeeAccount(luiz, accountId)).toBe(false);
  });
});
