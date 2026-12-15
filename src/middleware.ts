import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE, verifySessionToken } from '@/lib/auth';

/**
 * Barreira de entrada: sem sessão válida, só a tela de login abre. O papel e o
 * módulo são conferidos depois, no servidor (`requireArea`), contra o banco.
 */
export async function middleware(request: NextRequest) {
  const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const path = request.nextUrl.pathname;
  // O login e os links de convite e de nova senha abrem sem sessão.
  const isLogin = path === '/entrar' || path.startsWith('/definir-senha/');

  // A tela de login abre sempre: quem foi desativado tem cookie válido e precisa dela.
  if (!session && !isLogin) return NextResponse.redirect(new URL('/entrar', request.url));
  return NextResponse.next();
}

// Webhooks chegam sem sessão; cada rota confere o próprio segredo.
export const config = { matcher: ['/((?!_next/|favicon.ico|api/health|api/webhooks/).*)'] };
