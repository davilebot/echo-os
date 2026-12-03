import { Logo } from '@/components/icons';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Entrar' };

export default function EntrarPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-[380px]">
        <div className="mb-8 flex items-center justify-center gap-2">
          <Logo />
          <span className="font-display text-[19px] leading-none font-bold tracking-[-0.03em] text-fg-3">OS</span>
        </div>
        <div className="rounded-card bg-surface p-7 shadow-surface">
          <h1 className="font-display text-[22px] font-bold tracking-[-0.03em]">Entrar</h1>
          <p className="mt-1 text-[13px] text-fg-3">Carteira, projetos e conhecimento da Echo.</p>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
