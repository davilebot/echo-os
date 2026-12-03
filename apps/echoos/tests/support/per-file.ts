import postgres from 'postgres';
import { vi } from 'vitest';

import { TEMPLATE_DB, adminUrl, urlFor } from './db-urls';

/*
 * Roda em cada arquivo de teste, antes de qualquer import do app:
 * copia o banco modelo e aponta DATABASE_URL para a cópia.
 */
const name = `echoos_teste_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
const admin = postgres(adminUrl(), { max: 1, onnotice: () => {} });
await admin.unsafe(`create database ${name} template ${TEMPLATE_DB}`);
await admin.end();
process.env.DATABASE_URL = urlFor(name);

/* O que só existe dentro do Next vira peça neutra. */
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error(`redirect:${to}`), { redirectTo: to });
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/lib/session', async () => (await import('./actor')).sessionMock());
