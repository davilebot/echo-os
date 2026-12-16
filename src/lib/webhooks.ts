import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';

import { db } from '@/db';
import { people, roles } from '@/db/schema';

/** Compara segredos sem vazar pelo tempo de resposta. Segredo não configurado nunca confere. */
export function same(given: string | null | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const hmac = (secret: string, body: string, encoding: 'hex' | 'base64') => createHmac('sha256', secret).update(body).digest(encoding);

/** Quem assina o que o sistema grava sozinho: a primeira pessoa ativa da diretoria. */
export async function systemActor(): Promise<number> {
  const [p] = await db.select({ id: people.id }).from(people).innerJoin(roles, eq(roles.id, people.roleId)).where(and(eq(roles.key, 'diretoria'), eq(people.active, true))).orderBy(asc(people.id)).limit(1);
  if (!p) throw new Error('Nenhuma pessoa ativa da diretoria para registrar o aviso.');
  return p.id;
}

export const reply = (status: number, message: string) => Response.json({ ok: status < 300, message }, { status });
