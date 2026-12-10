'use client';

import { renamePage } from '@/app/(app)/task-actions';

export function TitleInput({ id, title }: { id: number; title: string }) {
  return (
    <input
      defaultValue={title}
      aria-label="Título da página"
      placeholder="Sem título"
      onBlur={(e) => e.target.value !== title && void renamePage(id, e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className="w-full bg-transparent font-display text-[36px] leading-[1.15] font-semibold tracking-[-0.03em] outline-none placeholder:text-fg-4"
    />
  );
}
