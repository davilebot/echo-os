import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { db } from '@/db';
import { memberships, people } from '@/db/schema';
import { filterablePeople } from '@/lib/access';
import { CARLA, DAVI, LUIZ, actAs } from '../support/actor';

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
