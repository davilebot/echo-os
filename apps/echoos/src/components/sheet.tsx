'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import { Icon } from './icons';

/**
 * Folha modal. É o `<dialog>` do navegador, que já prende o foco, fecha no Esc
 * e devolve o foco a quem abriu: nada disso precisa ser reescrito.
 *
 * Modal escurece o fundo (regra da Apple); trabalho paralelo, como a ficha ao
 * lado da lista, não usa isto.
 */
export function Sheet({ open, onClose, title, description, footer, children }: { open: boolean; onClose: () => void; title: string; description?: string; footer?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // O showModal leva o foco ao primeiro botão (o Fechar); o `autoFocus` do React já rodou antes, escondido.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        // Clique no fundo escurecido (fora da caixa) fecha.
        if (event.target === event.currentTarget) onClose();
      }}
      aria-label={title}
      className="m-auto mt-[6vh] w-[min(640px,calc(100%-32px))] rounded-sheet bg-surface p-0 text-fg shadow-pop backdrop:bg-[var(--scrim)] open:animate-[grow-in_260ms_var(--ease-out)] backdrop:open:animate-[fade-in_200ms_var(--ease-out)]"
    >
      <div className="grid gap-[18px] p-6">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-[20px] leading-tight font-semibold tracking-[-0.02em]">{title}</h2>
            {description ? <p className="mt-1 text-[13px] text-fg-3">{description}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="grid size-8 cursor-pointer place-items-center rounded-full bg-fill-soft text-fg-2 hover:text-fg">
            <Icon name="fechar" className="size-4" />
          </button>
        </header>
        {children}
        {footer ? <footer className="flex justify-end gap-2">{footer}</footer> : null}
      </div>
    </dialog>
  );
}
