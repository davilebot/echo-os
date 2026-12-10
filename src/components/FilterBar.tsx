'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { Select, cx } from '@/components/ui';

export type FilterDef = { name: string; label: string; options: Array<{ value: string; label: string }> };

/** Filtros numa linha só, acima da lista. Cada troca vai para a URL, então a visão pode ser guardada e compartilhada. */
export function FilterBar({ filters, search, className }: { filters: FilterDef[]; /** Placeholder da busca por texto (vai para ?q=). */ search?: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const active = filters.some((f) => params.get(f.name)) || Boolean(params.get('q'));
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      {search ? (
        <input
          type="search"
          aria-label={search}
          placeholder={search}
          defaultValue={params.get('q') ?? ''}
          onChange={(e) => set('q', e.target.value.trim())}
          className="h-8 w-48 rounded-ctl bg-surface px-3 text-[12.5px] outline-none ring-1 ring-line ring-inset placeholder:text-fg-4 focus:ring-accent-mark"
        />
      ) : null}
      {filters.map((f) => (
        <Select key={f.name} aria-label={f.label} value={params.get(f.name) ?? ''} onChange={(e) => set(f.name, e.target.value)} className={cx('h-8 !w-auto min-w-[132px] !text-[12.5px]', params.get(f.name) && 'ring-fg-4')}>
          <option value="">{f.label}</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      ))}
      {active ? (
        <button
          type="button"
          onClick={() => {
            const next = new URLSearchParams();
            const mes = params.get('mes');
            if (mes) next.set('mes', mes);
            router.replace(`${pathname}?${next}`, { scroll: false });
          }}
          className="h-8 cursor-pointer rounded-full px-3 text-[12.5px] font-medium text-fg-3 hover:bg-fill-soft hover:text-fg"
        >
          Limpar
        </button>
      ) : null}
    </div>
  );
}
