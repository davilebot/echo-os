'use client';

import { useRouter } from 'next/navigation';
import { useRef, useTransition } from 'react';

import { importSkill } from '@/app/(app)/knowledge-actions';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';

/** Importar uma skill (.md ou .zip com SKILL.md). Abre a página criada. */
export function ImportSkill() {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".md,.zip"
        aria-label="Arquivo da skill"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const form = new FormData();
          form.set('file', file);
          start(async () => {
            const r = await importSkill(form);
            if (!r.ok) return toast(r.error);
            toast('Skill importada como rascunho.');
            router.push(`/paginas/${r.pageId}`);
          });
        }}
      />
      <Button variant="secondary" capsule disabled={pending} onClick={() => input.current?.click()}>
        {pending ? 'Importando…' : 'Importar skill'}
      </Button>
    </>
  );
}
