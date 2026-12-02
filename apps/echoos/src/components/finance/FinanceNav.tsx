'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

import { cx } from '@/components/ui';

const TABS = [
  { href: '/financeiro', label: 'Visão geral' },
  { href: '/financeiro/lancamentos', label: 'Lançamentos' },
  { href: '/financeiro/receber', label: 'Receber' },
  { href: '/financeiro/pagar', label: 'Pagar' },
  { href: '/financeiro/recorrencias', label: 'Recorrências' },
  { href: '/financeiro/ajustes', label: 'Ajustes' },
];

/** Abas do financeiro, no controle segmentado da Apple. O mês escolhido acompanha a troca de aba. */
export function FinanceNav() {
  const pathname = usePathname();
  const params = useSearchParams();
  const mes = params.get('mes');
  return (
    <nav aria-label="Financeiro" className="-mx-1 overflow-x-auto px-1">
      <div className="inline-flex rounded-ctl bg-fill-soft p-[3px]">
        {TABS.map((tab) => {
          const active = tab.href === '/financeiro' ? pathname === tab.href : pathname.startsWith(tab.href);
          const keepMonth = mes && tab.href !== '/financeiro/ajustes' && tab.href !== '/financeiro/recorrencias';
          return (
            <Link
              key={tab.href}
              href={keepMonth ? `${tab.href}?mes=${mes}` : tab.href}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'grid h-7 place-items-center rounded-[7px] px-3.5 text-[12.5px] font-medium whitespace-nowrap transition-colors',
                active ? 'bg-surface text-fg shadow-xs ring-1 ring-line' : 'text-fg-3 hover:text-fg-2',
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
