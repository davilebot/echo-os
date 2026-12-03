'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';

import { importSkill, importSkillFromUrl } from '@/app/(app)/knowledge-actions';
import { Label, Sheet, field } from '@/components/clients/ClientForms';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';

/** Importar uma skill pelo link (GitHub ou Hugging Face) ou por arquivo (.md ou .zip). Abre a página criada. */
export function ImportSkill() {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const finish = (r: { ok: true; pageId?: number } | { ok: false; error: string }) => {
    if (!r.ok) return toast(r.error);
    toast('Skill importada como rascunho.');
    setOpen(false);
    router.push(`/paginas/${r.pageId}`);
  };
  return (
    <>
      <Button variant="secondary" capsule onClick={() => setOpen(true)}>Importar skill</Button>
      {open ? (
        <Sheet title="Importar skill" onClose={() => setOpen(false)}>
          <form className="grid gap-5" action={(form) => start(async () => finish(await importSkillFromUrl(String(form.get('url') ?? ''))))}>
            <Label text="Link da pasta da skill no GitHub ou no Hugging Face">
              <input name="url" type="url" required autoFocus placeholder="https://github.com/dono/repositorio/tree/main/skills/minha-skill" className={field} />
            </Label>
            <p className="text-[13px] text-fg-3">A pasta precisa ter o SKILL.md. Os outros arquivos dela (scripts, referências, modelos) ficam guardados junto. Repositório público, até 100 arquivos e 5 MB.</p>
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
