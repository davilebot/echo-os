'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { logout } from '@/app/actions';
import { cx } from '@/components/cx';
import { Icon, Logo, type IconName } from '@/components/icons';
import { Kbd } from '@/components/ui';
import { initials } from '@/lib/format';
import { openCommandPalette } from './CommandPalette';
import { ThemeChoice } from './ThemeChoice';

export type ShellProps = {
  me: { name: string; roleName: string };
  inbox: number;
  myTasks: number;
  favorites: Array<{ href: string; label: string; icon: IconName }>;
  spaces: Array<{ id: number; name: string; projects: Array<{ id: number; name: string }> }>;
  settings: boolean;
};

export const MAIN: Array<{ href: string; label: string; icon: IconName; count?: 'inbox' | 'myTasks' }> = [
  { href: '/inicio', label: 'Início', icon: 'inicio' },
  { href: '/caixa', label: 'Caixa de entrada', icon: 'caixa', count: 'inbox' },
  { href: '/tarefas', label: 'Minhas tarefas', icon: 'tarefa', count: 'myTasks' },
  { href: '/clientes', label: 'Clientes', icon: 'empresa' },
  { href: '/conhecimento', label: 'Conhecimento', icon: 'livro' },
];

function NavLink({ href, label, icon, count, hot, depth = 0 }: { href: string; label: string; icon?: IconName; count?: number; hot?: boolean; depth?: number }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== '/inicio' && pathname.startsWith(`${href}/`));
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex h-[32px] min-w-0 items-center gap-2.5 rounded-ctl px-2.5 font-medium transition-colors',
        depth ? 'pl-[34px] text-[12.5px] font-normal' : '',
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

function Section({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="caps flex w-full cursor-pointer items-center gap-1 px-2.5 pb-1 text-left hover:text-fg-2">
        {title}
        <Icon name="chevron" className={cx('size-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open ? <div className="grid gap-0.5">{children}</div> : null}
    </div>
  );
}

/**
 * Barra lateral em vidro (Engagement): marca, busca ⌘K, o pessoal (Início,
 * Caixa, Minhas tarefas), Clientes e Conhecimento, depois Favoritos e Espaços
 * como no ClickUp. Ajustes e a pessoa embaixo.
 */
export function Sidebar({ me, inbox, myTasks, favorites, spaces, settings }: ShellProps) {
  const counts = { inbox, myTasks };
  return (
    <aside aria-label="Navegação" className="glass fixed inset-y-2 left-2 z-40 hidden w-[248px] flex-col rounded-card p-2 md:flex">
      <Link href="/inicio" className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-3.5">
        <Logo />
        <span className="font-display text-[19px] leading-none font-bold tracking-[-0.03em] text-fg-3">OS</span>
      </Link>

      <button type="button" onClick={openCommandPalette} className="mb-2.5 flex h-[34px] cursor-pointer items-center gap-2 rounded-ctl bg-sunken px-2.5 text-[12.5px] text-fg-4 hover:text-fg-3">
        <Icon name="busca" className="size-4" />
        Buscar ou criar…
        <span className="ml-auto">
          <Kbd>⌘K</Kbd>
        </span>
      </button>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <nav aria-label="Principal" className="grid gap-0.5">
          {MAIN.map((item) => (
            <NavLink key={item.href} {...item} count={item.count ? counts[item.count] : undefined} hot={item.count === 'inbox'} />
          ))}
        </nav>

        {favorites.length ? (
          <Section title="Favoritos">
            {favorites.map((fav) => (
              <NavLink key={fav.href} href={fav.href} label={fav.label} icon={fav.icon} />
            ))}
          </Section>
        ) : null}

        <Section title="Espaços">
          {spaces.map((space) => (
            <div key={space.id} className="grid gap-0.5">
              <NavLink href={`/espacos/${space.id}`} label={space.name} icon="espaco" />
              {space.projects.slice(0, 6).map((project) => (
                <NavLink key={project.id} href={`/projetos/${project.id}`} label={project.name.split(' · ').at(-1) ?? project.name} depth={1} />
              ))}
            </div>
          ))}
        </Section>
      </div>

      {settings ? (
        <nav aria-label="Configuração" className="mt-2 grid gap-0.5">
          <NavLink href="/ajustes" label="Ajustes" icon="ajustes" />
        </nav>
      ) : null}

      <div className="mt-1 flex items-center gap-2.5 rounded-ctl p-1.5">
        <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-[#d8e3f0] text-[12px] font-semibold text-[#27415f]">{initials(me.name)}</span>
        <span className="grid min-w-0 flex-1 leading-tight">
          <b className="truncate text-[12.5px] font-medium">{me.name}</b>
          <small className="text-[11px] text-fg-4">{me.roleName}</small>
        </span>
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
