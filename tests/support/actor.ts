import { eq } from 'drizzle-orm';

import type { Me } from '@/lib/session';

/** Quem está "logado" no teste. Troque com `actAs('luiz@demo.echoos')`. */
let current: Me | null = null;

export function sessionMock() {
  return {
    getMe: async () => {
      if (!current) throw new Error('Teste sem pessoa logada: chame actAs() antes.');
      return current;
    },
  };
}

export async function actAs(email: string): Promise<Me> {
  const { db } = await import('@/db');
  const { people, roles } = await import('@/db/schema');
  const [row] = await db
    .select({ id: people.id, name: people.name, email: people.email, role: roles.key, roleName: roles.name })
    .from(people)
    .innerJoin(roles, eq(roles.id, people.roleId))
    .where(eq(people.email, email));
  if (!row) throw new Error(`Pessoa fictícia não encontrada: ${email}`);
  current = { ...row, role: row.role as Me['role'] };
  return current;
}

export const DAVI = 'davi@demo.echoos';
export const LUIZ = 'luiz@demo.echoos';
export const CARLA = 'carla@demo.echoos';
export const RAFAEL = 'rafael@demo.echoos';
