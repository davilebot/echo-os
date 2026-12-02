import 'server-only';

import { eq } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import { db } from '@/db';
import { people, roles } from '@/db/schema';
import { SESSION_COOKIE, verifySessionToken, type Role } from './auth';

export type Me = { id: number; name: string; email: string; role: Role; roleName: string };

/**
 * A pessoa da requisição, relida do banco a cada vez: desativar alguém ou mudar
 * o papel vale na hora, mesmo com o cookie antigo.
 */
export const getMe = cache(async (): Promise<Me> => {
  const store = await cookies();
  const session = await verifySessionToken(store.get(SESSION_COOKIE)?.value);
  if (!session) redirect('/entrar');
  const [row] = await db
    .select({ id: people.id, name: people.name, email: people.email, active: people.active, version: people.sessionVersion, role: roles.key, roleName: roles.name })
    .from(people)
    .innerJoin(roles, eq(roles.id, people.roleId))
    .where(eq(people.id, session.uid));
  // Senha trocada ou acesso desativado: a sessão antiga deixa de valer.
  if (!row || !row.active || row.version !== session.v) redirect('/entrar');
  return { id: row.id, name: row.name, email: row.email, role: row.role as Role, roleName: row.roleName };
});
