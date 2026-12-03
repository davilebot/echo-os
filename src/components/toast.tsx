'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

/**
 * Aviso curto no rodapé, com "Desfazer" quando a ação tem volta.
 *
 * Princípio do produto: ação comum acontece na hora e oferece desfazer;
 * confirmação fica só para o que é irreversível.
 */
type Toast = { id: number; message: string; undo?: () => void };

const ToastContext = createContext<(message: string, undo?: () => void) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback((message: string, undo?: () => void) => {
    clearTimeout(timer.current);
    setToast({ id: Date.now(), message, undo });
    timer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[80] flex justify-center px-4 md:bottom-6">
        {toast ? (
          <div key={toast.id} className="pointer-events-auto flex items-center gap-4 rounded-full bg-ink-800 py-2 pr-2 pl-5 text-[13px] text-white shadow-pop animate-[grow-in_220ms_var(--ease-out)]">
            <span>{toast.message}</span>
            {toast.undo ? (
              <button
                type="button"
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
                className="h-7 cursor-pointer rounded-full bg-white/10 px-3 font-medium text-brand-400 hover:bg-white/15"
              >
                Desfazer
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}
