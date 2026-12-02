'use client';

import { useEffect, useState } from 'react';

import { Icon } from '@/components/icons';
import { SegmentedControl } from '@/components/ui';

type Theme = 'system' | 'light' | 'dark';
const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Theme, string> = { system: 'Tema do sistema', light: 'Tema claro', dark: 'Tema escuro' };

/** O tema deste navegador: sistema, claro ou escuro. */
function useTheme() {
  const [theme, setTheme] = useState<Theme>('system');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('echo-theme');
      if (saved === 'light' || saved === 'dark') setTheme(saved);
    } catch {}
  }, []);

  function choose(next: Theme) {
    setTheme(next);
    if (next === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    try {
      if (next === 'system') localStorage.removeItem('echo-theme');
      else localStorage.setItem('echo-theme', next);
    } catch {}
  }

  return [theme, choose] as const;
}

/** Alterna sistema → claro → escuro (a barra lateral). A escolha é só deste navegador. */
export function ThemeChoice() {
  const [theme, choose] = useTheme();
  return (
    <button type="button" onClick={() => choose(NEXT[theme])} aria-label={`${LABEL[theme]}. Trocar`} title={LABEL[theme]} className="grid size-7 cursor-pointer place-items-center rounded-sm text-fg-3 hover:bg-fill-soft hover:text-fg">
      <Icon name={theme === 'dark' ? 'lua' : theme === 'light' ? 'sol' : 'auto'} className="size-4" />
    </button>
  );
}

/** As três escritas lado a lado (o Mais do celular, onde não há onde passar o mouse). */
export function ThemeSegmented() {
  const [theme, choose] = useTheme();
  return (
    <SegmentedControl
      label="Tema"
      value={theme}
      onChange={choose}
      options={[
        { value: 'system', label: 'Automático' },
        { value: 'light', label: 'Claro' },
        { value: 'dark', label: 'Escuro' },
      ]}
    />
  );
}
