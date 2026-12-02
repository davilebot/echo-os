'use client';

import { useEffect, useRef, useState } from 'react';

import { cx } from './cx';

/** "···" com um menu: o que é raro (apagar, duplicar) não fica à vista o tempo todo. */
/** `up`: no rodapé de uma folha o menu abre para cima e alinhado à esquerda (para baixo ele sairia da folha). */
export function MoreMenu({ label, items, quiet, up }: { label: string; items: Array<{ label: string; onSelect: () => void; danger?: boolean }>; quiet?: boolean; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          'grid h-7 w-8 cursor-pointer place-items-center rounded-[7px] text-[15px] leading-none tracking-[1px] text-fg-3 transition-opacity hover:bg-fill hover:text-fg aria-expanded:bg-fill aria-expanded:text-fg',
          // Só aparece com o mouse em cima (ou o foco dentro); no toque fica sempre.
          quiet && 'opacity-0 group-focus-within/blk:opacity-100 group-hover/blk:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100',
        )}
      >
        ···
      </button>
      {open ? (
        <div role="menu" className={cx('absolute z-20 min-w-48', up ? 'bottom-full left-0 mb-1' : 'top-full right-0 mt-1', ' rounded-ctl bg-surface p-1 shadow-pop ring-1 ring-line animate-[grow-in_160ms_var(--ease-out)]')}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={cx('block h-8 w-full cursor-pointer rounded-[7px] px-2.5 text-left text-[13px] whitespace-nowrap hover:bg-hover', item.danger && 'hover:text-bad')}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
