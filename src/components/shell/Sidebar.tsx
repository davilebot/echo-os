'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment } from 'react';

import { logout } from '@/app/actions';
import { cx } from '@/components/cx';
import { Icon, Logo, type IconName } from '@/components/icons';
import { Kbd } from '@/components/ui';
import { initials } from '@/lib/format';
import { openCommandPalette } from './CommandPalette';
import { ThemeChoice } from './ThemeChoice';

/** Onde as telas do Conhecimento põem a árvore delas, dentro da barra lateral. */
export const KNOWLEDGE_SLOT = 'barra-conhecimento';

export type ShellProps = {
  me: { name: string; roleName: string };
  inbox: number;
  myTasks: number;
  settings: boolean;
};

export const MAIN: Array<{ href: string; label: string; icon: IconName; count?: 'inbox' | 'myTasks'; diretoria?: boolean }> = [
  { href: '/inicio', label: 'Início', icon: 'inicio', count: 'inbox' },
  { href: '/tarefas', label: 'Minhas tarefas', icon: 'tarefa', count: 'myTasks' },
  { href: '/clientes', label: 'Clientes', icon: 'empresa' },
  { href: '/projetos', label: 'Projetos', icon: 'espaco' },
  { href: '/metricas', label: 'Métricas', icon: 'resultados' },
  { href: '/financeiro', label: 'Financeiro', icon: 'dinheiro', diretoria: true },
  { href: '/conhecimento', label: 'Conhecimento', icon: 'livro' },
];

function NavLink({ href, label, icon, count, hot }: { href: string; label: string; icon?: IconName; count?: number; hot?: boolean }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== '/inicio' && pathname.startsWith(`${href}/`)) || (href === '/clientes' && pathname.startsWith('/contratos')) || (href === '/conhecimento' && pathname.startsWith('/paginas/'));
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex h-10 min-w-0 items-center gap-3 rounded-ctl px-3 text-[14px] font-medium transition-colors',
        active ? 'bg-fill text-fg [&_svg]:text-accent' : 'text-fg-2 hover:bg-fill-soft',
      )}
    >
      {icon ? <Icon name={icon} /> : null}
      <span className="truncate">{label}</span>
      {count ? (
        <span className={cx('ml-auto tabular-nums', hot ? 'grid h-[18px] min-w-[18px] place-items-center rounded-full bg-pri px-[5px] text-[10.5px] font-semibold text-pri-fg' : 'text-[11.5px] text-fg-3')}>{count}</span>
      ) : null}
    </Link>
  );
}

/**
 * Barra lateral em vidro: marca, busca ⌘K e cinco destinos só. Os avisos
 * (menções, tarefas recebidas) moram no Início; os projetos, numa tela própria.
 * Ajustes e a pessoa embaixo.
 */
export function Sidebar({ me, inbox, myTasks, settings }: ShellProps) {
  const counts = { inbox, myTasks };
  return (
    <aside aria-label="Navegação" className="glass fixed inset-y-3 left-3 z-40 hidden w-[244px] flex-col rounded-card p-3 md:flex">
      <Link href="/inicio" className="flex items-center gap-1.5 px-3 pt-3 pb-6">
        <Logo />
        <span className="font-display text-[19px] leading-none font-bold tracking-[-0.03em] text-fg-3">OS</span>
      </Link>

      <button type="button" onClick={openCommandPalette} className="mb-5 flex h-10 cursor-pointer items-center gap-2.5 rounded-ctl bg-sunken px-3 text-[13px] text-fg-4 hover:text-fg-3">
        <Icon name="busca" className="size-4" />
        Buscar ou criar…
        <span className="ml-auto">
          <Kbd>⌘K</Kbd>
        </span>
      </button>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <nav aria-label="Principal" className="grid gap-1">
          {MAIN.filter((item) => !item.diretoria || settings).map((item) => (
            <Fragment key={item.href}>
              <NavLink {...item} count={item.count ? counts[item.count] : undefined} hot={item.count === 'inbox'} />
              {/* A árvore do Conhecimento entra aqui, embaixo do item, quando a tela do Conhecimento está aberta. */}
              {item.href === '/conhecimento' ? <div id={KNOWLEDGE_SLOT} className="empty:hidden" /> : null}
            </Fragment>
          ))}
        </nav>
      </div>

      {settings ? (
        <nav aria-label="Configuração" className="mt-2 grid gap-0.5">
          <NavLink href="/ajustes" label="Ajustes" icon="ajustes" />
        </nav>
      ) : null}

      <div className="mt-1 flex items-center gap-2.5 rounded-ctl p-1.5">
        <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-[#d8e3f0] text-[12px] font-semibold text-[#27415f]">{initials(me.name)}</span>
        <Link href="/conta" title="Minha conta" className="grid min-w-0 flex-1 rounded-sm leading-tight hover:underline">
          <b className="truncate text-[12.5px] font-medium">{me.name}</b>
          <small className="text-[11px] text-fg-4">{me.roleName}</small>
        </Link>
        <ThemeChoice />
        <form action={logout}>
          <button type="submit" aria-label="Sair" title="Sair" className="grid size-7 cursor-pointer place-items-center rounded-sm text-fg-3 hover:bg-fill-soft hover:text-fg">
            <Icon name="sair" className="size-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
