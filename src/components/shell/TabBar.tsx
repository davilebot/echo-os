'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { logout } from '@/app/actions';
import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { openCommandPalette } from './CommandPalette';
import type { ShellProps } from './Sidebar';
import { ThemeSegmented } from './ThemeChoice';

/** Celular: barra de abas flutuante em vidro. O resto mora no "Mais". */
export function TabBar({ inbox, settings }: ShellProps) {
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  const tabs = [
    { href: '/inicio', label: 'Início', icon: 'inicio' as const, badge: inbox },
    { href: '/tarefas', label: 'Tarefas', icon: 'tarefa' as const },
    { href: '/clientes', label: 'Clientes', icon: 'empresa' as const },
    { href: '/projetos', label: 'Projetos', icon: 'espaco' as const },
  ];
  const item = 'relative flex flex-1 flex-col items-center gap-0.5 rounded-full py-1.5 text-[10.5px] font-medium';
  return (
    <>
      <nav aria-label="Áreas" className="glass fixed inset-x-3 bottom-[calc(10px+env(safe-area-inset-bottom))] z-50 flex rounded-full p-1.5 md:hidden">
        {tabs.map((tab) => {
          const active = pathname.startsWith(tab.href);
          return (
            <Link key={tab.href} href={tab.href} aria-current={active ? 'page' : undefined} className={cx(item, active ? 'bg-fill text-accent' : 'text-fg-3')}>
              <Icon name={tab.icon} />
              {tab.label}
              {tab.badge ? <span className="absolute top-1 right-[calc(50%-18px)] grid h-4 min-w-4 place-items-center rounded-full bg-pri px-1 text-[9.5px] text-pri-fg">{tab.badge}</span> : null}
            </Link>
          );
        })}
        <button type="button" onClick={() => setMore(true)} aria-expanded={more} className={cx(item, 'cursor-pointer', more ? 'bg-fill text-accent' : 'text-fg-3')}>
          <Icon name="pontos" />
          Mais
        </button>
      </nav>
      {more ? (
        <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-label="Mais">
          <button type="button" aria-label="Fechar" className="absolute inset-0 bg-[var(--scrim)] animate-[fade-in_200ms]" onClick={() => setMore(false)} />
          <div className="absolute inset-x-2 bottom-2 grid gap-1 rounded-sheet bg-surface p-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-pop animate-[grow-in_220ms_var(--ease-out)]">
            <button type="button" onClick={() => { setMore(false); openCommandPalette(); }} className="flex h-11 cursor-pointer items-center gap-3 rounded-inner bg-sunken px-3 text-[14px] text-fg-3">
              <Icon name="busca" /> Buscar ou criar…
            </button>
            <Link href="/metricas" className="flex h-11 items-center gap-3 rounded-inner px-3 text-[14px] hover:bg-hover"><Icon name="resultados" /> Métricas</Link>
            {settings ? <Link href="/financeiro" className="flex h-11 items-center gap-3 rounded-inner px-3 text-[14px] hover:bg-hover"><Icon name="dinheiro" /> Financeiro</Link> : null}
            <Link href="/conhecimento" className="flex h-11 items-center gap-3 rounded-inner px-3 text-[14px] hover:bg-hover"><Icon name="livro" /> Conhecimento</Link>
            {settings ? <Link href="/ajustes" className="flex h-11 items-center gap-3 rounded-inner px-3 text-[14px] hover:bg-hover"><Icon name="ajustes" /> Ajustes</Link> : null}
            <Link href="/conta" className="flex h-11 items-center gap-3 rounded-inner px-3 text-[14px] hover:bg-hover"><Icon name="pessoas" /> Minha conta</Link>
            <div className="flex items-center justify-between px-3 pt-2">
              <ThemeSegmented />
              <form action={logout}><button type="submit" className="h-9 cursor-pointer rounded-ctl px-3 text-[13px] text-fg-2 hover:bg-hover">Sair</button></form>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
