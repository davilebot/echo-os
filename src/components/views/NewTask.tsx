'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { createTask, taskTargets } from '@/app/(app)/task-actions';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Button, Field, Input, Select } from '@/components/ui';
import { onForm } from '@/components/form-submit';

const OPEN_EVENT = 'echo:new-task';
const LAST_KEY = 'echoos:nova-tarefa:projeto';

/** Abre a folha de tarefa nova de qualquer lugar (⌘K, Minhas tarefas). */
export function openNewTask(title = '') {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: title }));
}

export function NewTaskButton() {
  return <Button onClick={() => openNewTask()}>Nova tarefa</Button>;
}

/**
 * Tarefa avulsa, sem precisar entrar no projeto: título, onde fica e prazo.
 * Fica com quem criou e abre na folha lateral para completar o resto.
 */
export function NewTaskSheet() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [targets, setTargets] = useState<Array<{ id: number; name: string }> | null>(null);
  const [projectId, setProjectId] = useState('');
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  useEffect(() => {
    const onOpen = (event: Event) => {
      setTitle(String((event as CustomEvent<string>).detail ?? ''));
      setOpen(true);
      start(async () => {
        const list = await taskTargets();
        setTargets(list);
        const last = localStorage.getItem(LAST_KEY);
        setProjectId(list.some((p) => String(p.id) === last) ? last! : String(list[0]?.id ?? ''));
      });
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  if (!open) return null;
  return (
    <Sheet open onClose={() => setOpen(false)} title="Nova tarefa">
      <form
        className="grid gap-4"
        onSubmit={onForm((form) =>
          start(async () => {
            const result = await createTask({ projectId: Number(projectId), title, due: String(form.get('due') ?? ''), forMe: true });
            if (!result.ok) return toast(result.error);
            localStorage.setItem(LAST_KEY, projectId);
            setOpen(false);
            toast('Tarefa criada');
            const next = new URLSearchParams(params);
            next.set('tarefa', String(result.id));
            router.push(`${pathname}?${next}`, { scroll: false });
          })
        )}
      >
        <Field label="O que fazer" htmlFor="nt-title">
          <Input id="nt-title" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ligar para o cliente sobre a lista" data-autofocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
          <Field label="Onde fica" htmlFor="nt-project">
            <Select id="nt-project" value={projectId} onChange={(e) => setProjectId(e.target.value)} required disabled={!targets}>
              {!targets ? <option value="">Carregando…</option> : null}
              {targets?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Prazo" htmlFor="nt-due">
            <Input id="nt-due" name="due" type="date" />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button type="submit" disabled={pending || !projectId}>Criar tarefa</Button>
        </div>
      </form>
    </Sheet>
  );
}
