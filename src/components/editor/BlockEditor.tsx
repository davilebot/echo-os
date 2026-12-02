'use client';

import Mention from '@tiptap/extension-mention';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, ReactRenderer, useEditor, type Editor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { useRouter } from 'next/navigation';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

import { searchEverything, type SearchHit } from '@/app/(app)/search-actions';
import { cx } from '@/components/cx';
import { Icon, type IconName } from '@/components/icons';
import type { Doc } from '@/db/schema';

export const hrefFor = (id: string) => {
  const [kind, n] = id.split(':');
  return { conta: `/clientes/${n}`, tarefa: `?tarefa=${n}`, pagina: `/paginas/${n}`, projeto: `/projetos/${n}`, contrato: `/clientes?contrato=${n}`, pessoa: `/tarefas?pessoa=${n}` }[kind] ?? '#';
};

const KIND_ICON: Record<string, IconName> = { conta: 'empresa', tarefa: 'tarefa', pagina: 'pagina', projeto: 'espaco', pessoa: 'pessoas', contrato: 'contrato' };

type ListHandle = { onKeyDown: (props: SuggestionKeyDownProps) => boolean };

const MentionList = forwardRef<ListHandle, SuggestionProps<SearchHit>>(function MentionList({ items, command }, ref) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [items]);
  const pick = (i: number) => {
    const hit = items[i];
    if (hit) command({ id: `${hit.kind}:${hit.id}`, label: hit.label } as unknown as SearchHit);
  };
  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === 'ArrowDown') return setIndex((i) => (i + 1) % Math.max(items.length, 1)), true;
      if (event.key === 'ArrowUp') return setIndex((i) => (i - 1 + items.length) % Math.max(items.length, 1)), true;
      if (event.key === 'Enter') return pick(index), true;
      return false;
    },
  }));
  return (
    <div className="glass w-72 overflow-hidden rounded-xl p-1 text-[13px] animate-[grow-in_160ms_var(--ease-out)]">
      {items.length ? (
        items.map((hit, i) => (
          <button key={`${hit.kind}${hit.id}`} type="button" onMouseDown={(e) => (e.preventDefault(), pick(i))} className={cx('flex h-8 w-full cursor-pointer items-center gap-2 rounded-[7px] px-2 text-left', i === index ? 'bg-fill' : 'hover:bg-fill-soft')}>
            <Icon name={KIND_ICON[hit.kind] ?? 'pagina'} className="size-4 text-fg-3" />
            <span className="truncate">{hit.label}</span>
          </button>
        ))
      ) : (
        <p className="px-2 py-1.5 text-fg-3">Nada com esse nome.</p>
      )}
    </div>
  );
});

function suggestion() {
  return {
    char: '@',
    items: async ({ query }: { query: string }) => (await searchEverything(query, ['conta', 'tarefa', 'pagina', 'projeto'])).slice(0, 8),
    render: () => {
      let renderer: ReactRenderer<ListHandle, SuggestionProps<SearchHit>> | null = null;
      let box: HTMLDivElement | null = null;
      const place = (props: SuggestionProps<SearchHit>) => {
        const rect = props.clientRect?.();
        if (!rect || !box) return;
        box.style.left = `${rect.left + window.scrollX}px`;
        box.style.top = `${rect.bottom + window.scrollY + 6}px`;
      };
      return {
        onStart: (props: SuggestionProps<SearchHit>) => {
          renderer = new ReactRenderer(MentionList, { props, editor: props.editor });
          box = document.createElement('div');
          box.style.position = 'absolute';
          box.style.zIndex = '120';
          box.appendChild(renderer.element);
          document.body.appendChild(box);
          place(props);
        },
        onUpdate: (props: SuggestionProps<SearchHit>) => {
          renderer?.updateProps(props);
          place(props);
        },
        onKeyDown: (props: SuggestionKeyDownProps) => {
          if (props.event.key === 'Escape') return box?.remove(), true;
          return renderer?.ref?.onKeyDown(props) ?? false;
        },
        onExit: () => {
          box?.remove();
          renderer?.destroy();
        },
      };
    },
  };
}

/**
 * O editor em blocos: títulos, listas, checklist, citação, código e menções
 * (@cliente, @tarefa, @página). Atalhos de Markdown ("# ", "- ", "[ ] ").
 * Salva sozinho, um instante depois de parar de digitar.
 */
export function BlockEditor({ initial, onSave, placeholder = 'Escreva, ou digite @ para mencionar um cliente, tarefa ou página…', className, editable = true }: { initial: Doc | null; onSave?: (doc: Doc) => Promise<unknown> | void; placeholder?: string; className?: string; editable?: boolean }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [state, setState] = useState<'salvo' | 'salvando' | 'editando'>('salvo');

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
      Mention.configure({
        HTMLAttributes: { class: 'mention' },
        renderText: ({ node }) => `@${node.attrs.label}`,
        renderHTML: ({ node }) => ['a', { class: 'mention', 'data-id': node.attrs.id, href: hrefFor(String(node.attrs.id)) }, `@${node.attrs.label}`],
        suggestion: suggestion(),
      }),
    ],
    content: (initial ?? { type: 'doc', content: [] }) as JSONContent,
    editorProps: { attributes: { class: cx('prose-echo min-h-24 outline-none', className) } },
    onUpdate: ({ editor: ed }: { editor: Editor }) => {
      if (!onSave) return;
      setState('editando');
      clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        setState('salvando');
        // Cópia simples: os atributos do Tiptap não chegam como objeto comum à ação do servidor.
        await onSave(JSON.parse(JSON.stringify(ed.getJSON())) as Doc);
        setState('salvo');
      }, 700);
    },
  });

  return (
    <div
      className="relative"
      onClick={(event) => {
        const link = (event.target as HTMLElement).closest('a.mention') as HTMLAnchorElement | null;
        if (link) {
          event.preventDefault();
          router.push(link.getAttribute('href') ?? '#', { scroll: false });
        }
      }}
    >
      <EditorContent editor={editor} />
      {onSave ? (
        <span aria-live="polite" className="pointer-events-none absolute -top-6 right-0 text-[11px] text-fg-4">
          {state === 'salvando' ? 'Salvando…' : state === 'editando' ? '' : 'Salvo'}
        </span>
      ) : null}
    </div>
  );
}
