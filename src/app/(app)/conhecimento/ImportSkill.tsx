'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';

import { importSkill, importSkillFromUrl } from '@/app/(app)/knowledge-actions';
import { Label, Sheet, field } from '@/components/clients/ClientForms';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import { onForm } from '@/components/form-submit';

/** Importar uma skill pelo link (GitHub ou Hugging Face) ou por arquivo (.md ou .zip). Abre a página criada. */
export function ImportSkill() {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const finish = (r: { ok: true; pageId?: number; imported?: string[]; skipped?: string[] } | { ok: false; error: string }) => {
    if (!r.ok) return toast(r.error);
    setOpen(false);
    if (r.pageId) {
      toast('Skill importada como rascunho.');
      return router.push(`/paginas/${r.pageId}`);
    }
    // Repositório com várias skills: ficam todas no Conhecimento, como rascunho.
    toast(`${r.imported!.length} skills importadas como rascunho: ${r.imported!.join(', ')}.${r.skipped?.length ? ` ${r.skipped.length} já existiam.` : ''}`);
    router.refresh();
  };
  return (
    <>
      <Button variant="secondary" capsule onClick={() => setOpen(true)}>Importar skill</Button>
      {open ? (
        <Sheet title="Importar skill" onClose={() => setOpen(false)}>
          <form className="grid gap-5" onSubmit={onForm((form) => start(async () => finish(await importSkillFromUrl(String(form.get('url') ?? '')))))}>
            <Label text="Link da skill ou do repositório de skills no GitHub ou no Hugging Face">
              <input name="url" type="url" required autoFocus placeholder="https://github.com/dono/repositorio/tree/main/skills/minha-skill" className={field} />
            </Label>
            <p className="text-[13px] text-fg-3">Pode ser a pasta de uma skill ou um repositório com várias: cada pasta com SKILL.md vira uma skill. Os outros arquivos de cada uma (scripts, referências, modelos) ficam guardados junto. Repositório público, até 100 arquivos e 5 MB por skill.</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="ghost" disabled={pending} onClick={() => input.current?.click()}>Enviar arquivo .md ou .zip</Button>
              <Button type="submit" disabled={pending}>{pending ? 'Importando…' : 'Importar pelo link'}</Button>
            </div>
          </form>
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
              start(async () => finish(await importSkill(form)));
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}
