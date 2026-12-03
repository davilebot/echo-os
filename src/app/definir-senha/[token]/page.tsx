import { and, eq, gt } from 'drizzle-orm';

import { Logo } from '@/components/icons';
import { db } from '@/db';
import { people } from '@/db/schema';
import { hashToken } from '@/lib/access-links';

import { SetPasswordForm } from './SetPasswordForm';

export const metadata = { title: 'Definir senha' };

/** Primeiro acesso (convite) ou nova senha. O link vale uma vez, por 7 dias. */
export default async function DefinirSenhaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [row] = await db
    .select({ name: people.name, email: people.email, hasPassword: people.passwordHash })
    .from(people)
    .where(and(eq(people.setupTokenHash, hashToken(token)), gt(people.setupTokenExpiresAt, new Date()), eq(people.active, true)));
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-[380px]">
        <div className="mb-8 flex items-center justify-center gap-2">
          <Logo />
          <span className="font-display text-[19px] leading-none font-bold tracking-[-0.03em] text-fg-3">OS</span>
        </div>
        <div className="rounded-card bg-surface p-7 shadow-surface">
          {row ? (
            <>
              <h1 className="font-display text-[22px] font-bold tracking-[-0.03em]">{row.hasPassword ? 'Nova senha' : `Olá, ${row.name.split(' ')[0]}`}</h1>
              <p className="mt-1 text-[13px] text-fg-3">Crie a senha de {row.email}. Pelo menos 10 caracteres.</p>
              <SetPasswordForm token={token} />
            </>
          ) : (
            <>
              <h1 className="font-display text-[22px] font-bold tracking-[-0.03em]">Link inválido</h1>
              <p className="mt-2 text-[13.5px] leading-relaxed text-fg-3">Este link expirou ou já foi usado. Peça um novo para a diretoria, em Ajustes, Equipe.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
