/**
 * Sessão assinada: a parte que também roda no middleware (runtime edge).
 *
 * Cookie com HMAC-SHA256 pela Web Crypto, sem `node:` e sem banco. Ele leva o
 * id e o papel para o middleware decidir sem consultar nada; é uma cópia
 * possivelmente velha, e por isso o servidor relê o usuário a cada requisição
 * (`lib/session.ts`): rebaixar ou desativar alguém vale na hora.
 */
export type Role = 'diretoria' | 'gestor' | 'comercial';

export const SESSION_COOKIE = 'echoos_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type SessionPayload = { uid: number; role: Role; v: number; exp: number };

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error('AUTH_SECRET ausente ou curto demais (mínimo 32 caracteres).');
  return value;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(value: string): string {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
}

async function hmac(payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64UrlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))));
}

/** Comparação em tempo constante, para não vazar a assinatura por timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createSessionToken(session: { uid: number; role: Role; v: number }): Promise<string> {
  const payload: SessionPayload = { ...session, exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000 };
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  return `${encoded}.${await hmac(encoded)}`;
}

export async function verifySessionToken(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return null;

  const encoded = token.slice(0, separator);
  if (!safeEqual(token.slice(separator + 1), await hmac(encoded))) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (!Number.isInteger(payload.uid) || !Number.isInteger(payload.v) || !(payload.exp > Date.now())) return null;
    if (!['diretoria', 'gestor', 'comercial'].includes(payload.role)) return null;
    return payload;
  } catch {
    return null;
  }
}
