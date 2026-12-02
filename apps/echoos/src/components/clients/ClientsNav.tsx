import Link from 'next/link';

import { cx } from '@/components/cx';

/** Clientes e Contratos são duas vistas da mesma carteira. */
export function ClientsNav({ current }: { current: 'clientes' | 'contratos' }) {
  const item = (key: 'clientes' | 'contratos', href: string, label: string) => (
    <Link href={href} aria-current={current === key ? 'page' : undefined} className={cx('flex h-9 items-center rounded-full px-4 text-[13.5px] font-medium', current === key ? 'bg-pri text-pri-fg' : 'text-fg-2 hover:bg-hover')}>
      {label}
    </Link>
  );
  return (
    <nav aria-label="Carteira" className="flex gap-1">
      {item('clientes', '/clientes', 'Clientes')}
      {item('contratos', '/contratos', 'Contratos')}
    </nav>
  );
}
