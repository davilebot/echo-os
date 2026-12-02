import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import { headers } from 'next/headers';

/** Link de primeiro acesso ou de nova senha. Vale 7 dias e serve uma vez só. */
export const LINK_DAYS = 7;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token), expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000) };
}

/** Endereço do sistema como quem pediu enxerga (atrás do proxy do Easypanel também). */
export async function baseUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3300';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export const MIN_PASSWORD = 10;
export function passwordError(password: string, confirm?: string): string | null {
  if (password.length < MIN_PASSWORD) return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`;
  if (confirm !== undefined && password !== confirm) return 'As duas senhas não são iguais.';
  return null;
}
