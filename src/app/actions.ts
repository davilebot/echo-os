'use server';

import bcrypt from 'bcryptjs';
import { and, eq, gt, sql } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { people, roles } from '@/db/schema';
import { hashToken, passwordError } from '@/lib/access-links';
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, createSessionToken, type Role } from '@/lib/auth';
import { getMe } from '@/lib/session';

/** Tentativas erradas por email: depois de 8 em 15 minutos, espera. Fica em memória do servidor. */
const attempts = new Map<string, { n: number; since: number }>();
const WINDOW = 15 * 60_000;
const LIMIT = 8;

// Hash fixo para comparar mesmo quando o email não existe: a resposta demora igual.
const DUMMY = '$2b$10$3irXO7St5HF3VgxWzxpwAO8dWFfJpWl28w4VOeRQLLwEnGyQ86vga';

async function startSession(personId: number) {
  const [row] = await db.select({ role: roles.key, v: people.sessionVersion }).from(people).innerJoin(roles, eq(roles.id, people.roleId)).where(eq(people.id, personId));
  await db.update(people).set({ lastLoginAt: new Date() }).where(eq(people.id, personId));
  const store = await cookies();
  store.set(SESSION_COOKIE, await createSessionToken({ uid: personId, role: row.role as Role, v: row.v }), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_MAX_AGE_SECONDS });
}

export async function login(_: string | null, form: FormData): Promise<string | null> {
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  const password = String(form.get('password') ?? '');
  const tries = attempts.get(email);
  if (tries && Date.now() - tries.since < WINDOW && tries.n >= LIMIT) return 'Muitas tentativas. Espere 15 minutos ou peça um link de nova senha para a diretoria.';
  const [row] = await db.select({ id: people.id, hash: people.passwordHash, active: people.active }).from(people).where(eq(people.email, email));
  const ok = await bcrypt.compare(password, row?.hash ?? DUMMY);
  if (!row || !row.active || !row.hash || !ok) {
    const fresh = !tries || Date.now() - tries.since >= WINDOW;
    attempts.set(email, { n: fresh ? 1 : tries.n + 1, since: fresh ? Date.now() : tries.since });
    return 'Email ou senha não conferem.';
  }
  attempts.delete(email);
  await startSession(row.id);
  redirect('/inicio');
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/entrar');
}

/** Primeiro acesso ou nova senha pelo link: define a senha, invalida o link e entra. */
export async function setPasswordWithLink(token: string, _: string | null, form: FormData): Promise<string | null> {
  const password = String(form.get('password') ?? '');
  const bad = passwordError(password, String(form.get('confirm') ?? ''));
  if (bad) return bad;
  const [row] = await db
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.setupTokenHash, hashToken(token)), gt(people.setupTokenExpiresAt, new Date()), eq(people.active, true)));
  if (!row) return 'Este link expirou ou já foi usado. Peça um novo para a diretoria.';
  await db
    .update(people)
    .set({ passwordHash: await bcrypt.hash(password, 10), setupTokenHash: null, setupTokenExpiresAt: null, sessionVersion: sql`${people.sessionVersion} + 1` })
    .where(eq(people.id, row.id));
  await startSession(row.id);
  redirect('/inicio');
}

/** Trocar a própria senha: pede a atual, derruba as outras sessões e mantém esta. */
export async function changeMyPassword(_: { ok: boolean; message: string } | null, form: FormData): Promise<{ ok: boolean; message: string }> {
  const me = await getMe();
  const current = String(form.get('current') ?? '');
  const password = String(form.get('password') ?? '');
  const bad = passwordError(password, String(form.get('confirm') ?? ''));
  if (bad) return { ok: false, message: bad };
  const [row] = await db.select({ hash: people.passwordHash }).from(people).where(eq(people.id, me.id));
  if (!row?.hash || !(await bcrypt.compare(current, row.hash))) return { ok: false, message: 'A senha atual não confere.' };
  await db.update(people).set({ passwordHash: await bcrypt.hash(password, 10), sessionVersion: sql`${people.sessionVersion} + 1` }).where(eq(people.id, me.id));
  await startSession(me.id);
  return { ok: true, message: 'Senha trocada. Os outros aparelhos vão pedir login de novo.' };
}
