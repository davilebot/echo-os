'use client';

import { Command } from 'cmdk';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { logout } from '@/app/actions';
import { createPage } from '@/app/(app)/task-actions';
import { searchEverything, type SearchHit } from '@/app/(app)/search-actions';
import { Icon, type IconName } from '@/components/icons';
import { openNewTask } from '@/components/views/NewTask';
import { MAIN } from './Sidebar';

const OPEN_EVENT = 'echo:command';

export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const item = 'flex h-10 cursor-pointer items-center gap-3 rounded-inner px-2.5 text-[13.5px] data-[selected=true]:bg-selected';

/**
 * ⌘K: buscar qualquer cliente, tarefa, página ou pessoa e ir; ou criar.
 * Sem animação: é uma ação repetida o dia inteiro.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => startTransition(async () => setHits(await searchEverything(query))), 120);
    return () => clearTimeout(handle);
  }, [query, open]);

  const go = (href: string) => {
    setOpen(false);
    setQuery('');
    router.push(href);
  };

  const groups: Array<{ kind: SearchHit['kind']; heading: string; icon: IconName }> = [
    { kind: 'conta', heading: 'Clientes', icon: 'empresa' },
    { kind: 'tarefa', heading: 'Tarefas', icon: 'tarefa' },
    { kind: 'pagina', heading: 'Páginas', icon: 'pagina' },
    { kind: 'projeto', heading: 'Projetos', icon: 'espaco' },
  ];

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Buscar ou criar"
      shouldFilter={false}
      overlayClassName="fixed inset-0 z-[90] bg-[var(--scrim)]"
      contentClassName="fixed top-[14vh] left-1/2 z-[91] w-[min(600px,calc(100%-32px))] -translate-x-1/2 overflow-hidden rounded-sheet bg-surface text-fg shadow-pop"
    >
      <div className="flex items-center gap-2.5 border-b border-line-soft px-4">
        <Icon name="busca" className="text-fg-3" />
        <Command.Input value={query} onValueChange={setQuery} placeholder="Buscar cliente, tarefa, página ou ir para…" className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-fg-4" />
      </div>
      <Command.List className="max-h-[56vh] overflow-y-auto p-2 [&_[cmdk-group-heading]]:caps [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1">
        {groups.map((group) => {
          const list = hits.filter((hit) => hit.kind === group.kind);
          if (!list.length) return null;
          return (
            <Command.Group key={group.kind} heading={group.heading}>
              {list.map((hit) => (
                <Command.Item key={`${hit.kind}${hit.id}`} value={`${hit.kind}${hit.id}`} onSelect={() => go(hit.href)} className={item}>
                  <Icon name={group.icon} className="text-fg-2" />
                  <span className="truncate font-medium">{hit.label}</span>
                  {hit.hint ? <span className="ml-auto truncate text-[12px] text-fg-3">{hit.hint}</span> : null}
                </Command.Item>
              ))}
            </Command.Group>
          );
        })}
        {!query ? (
          <Command.Group heading="Ir para">
            {MAIN.map((area) => (
              <Command.Item key={area.href} value={area.label} onSelect={() => go(area.href)} className={item}>
                <Icon name={area.icon} className="text-fg-2" />
                {area.label}
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
        <Command.Group heading="Criar">
          <Command.Item value="nova tarefa" onSelect={() => { setOpen(false); setQuery(''); openNewTask(query); }} className={item}>
            <Icon name="tarefa" className="text-fg-2" />
            Nova tarefa{query ? <span className="truncate text-fg-3">“{query}”</span> : null}
          </Command.Item>
          <Command.Item value="nova página" onSelect={() => { setOpen(false); setQuery(''); void createPage(query); }} className={item}>
            <Icon name="pagina" className="text-fg-2" />
            Nova página{query ? <span className="text-fg-3">“{query}”</span> : null}
          </Command.Item>
          <Command.Item value="sair" onSelect={() => void logout()} className={item}>
            <Icon name="sair" className="text-fg-2" />
            Sair
          </Command.Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
