'use server';

import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { db } from '@/db';
import { people, roles } from '@/db/schema';
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, createSessionToken, type Role } from '@/lib/auth';

export async function login(_: string | null, form: FormData): Promise<string | null> {
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  const password = String(form.get('password') ?? '');
  const [row] = await db.select({ id: people.id, hash: people.passwordHash, active: people.active, role: roles.key }).from(people).innerJoin(roles, eq(roles.id, people.roleId)).where(eq(people.email, email));
  if (!row || !row.active || !row.hash || !(await bcrypt.compare(password, row.hash))) return 'Email ou senha não conferem.';
  const store = await cookies();
  store.set(SESSION_COOKIE, await createSessionToken({ uid: row.id, role: row.role as Role }), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_MAX_AGE_SECONDS });
  redirect('/inicio');
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/entrar');
}
