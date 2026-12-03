/*
 * Conversão entre o documento do editor (Tiptap) e Markdown, para exportar
 * páginas e skills e para importar uma skill. Cobre o que o editor produz:
 * títulos, parágrafos, listas (com e sem marcação), citação, código, menções.
 */
import type { Doc } from '@/db/schema';

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = { type: string; text?: string; marks?: Mark[]; attrs?: Record<string, unknown>; content?: Node[] };

function inline(nodes: Node[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === 'mention') return `@${String(n.attrs?.label ?? '')}`;
      if (n.type === 'hardBreak') return '  \n';
      let text = n.text ?? '';
      for (const m of n.marks ?? []) {
        if (m.type === 'bold') text = `**${text}**`;
        else if (m.type === 'italic') text = `*${text}*`;
        else if (m.type === 'code') text = `\`${text}\``;
        else if (m.type === 'strike') text = `~~${text}~~`;
        else if (m.type === 'link') text = `[${text}](${String(m.attrs?.href ?? '')})`;
      }
      return text;
    })
    .join('');
}

function block(n: Node, indent = ''): string {
  switch (n.type) {
    case 'heading':
      return `${'#'.repeat(Number(n.attrs?.level ?? 1))} ${inline(n.content)}`;
    case 'paragraph':
      return indent + inline(n.content);
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return (n.content ?? [])
        .map((item, i) => {
          const mark = n.type === 'orderedList' ? `${i + 1}.` : n.type === 'taskList' ? `- [${item.attrs?.checked ? 'x' : ' '}]` : '-';
          const [first, ...rest] = item.content ?? [];
          const head = `${indent}${mark} ${first ? inline(first.content) : ''}`;
          return [head, ...rest.map((child) => block(child, `${indent}  `))].join('\n');
        })
        .join('\n');
    case 'blockquote':
      return (n.content ?? []).map((c) => `> ${block(c)}`).join('\n');
    case 'codeBlock':
      return `\`\`\`${String(n.attrs?.language ?? '')}\n${inline(n.content)}\n\`\`\``;
    case 'horizontalRule':
      return '---';
    default:
      return inline(n.content);
  }
}

export function docToMarkdown(doc: Doc | null | undefined): string {
  return ((doc?.content ?? []) as Node[]).map((n) => block(n)).filter((s) => s !== '').join('\n\n') + '\n';
}

const text = (t: string): Node[] => (t ? [{ type: 'text', text: t }] : []);

/** Markdown simples para o editor. O que não reconhece vira parágrafo, sem perder texto. */
export function markdownToDoc(md: string): Doc {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: Node[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      out.push({ type: 'codeBlock', attrs: { language: fence[1] || null }, content: text(body.join('\n')) });
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      out.push({ type: 'heading', attrs: { level: Math.min(heading[1].length, 3) }, content: text(heading[2]) });
      i++;
      continue;
    }
    const listKind = (l: string) => (/^\s*[-*]\s+\[[ xX]\]\s/.test(l) ? 'taskList' : /^\s*[-*]\s+/.test(l) ? 'bulletList' : /^\s*\d+\.\s+/.test(l) ? 'orderedList' : null);
    const kind = listKind(line);
    if (kind) {
      const items: Node[] = [];
      while (i < lines.length && listKind(lines[i]) === kind) {
        const l = lines[i++];
        const checked = /\[[xX]\]/.test(l);
        const body = l.replace(/^\s*([-*]\s+(\[[ xX]\]\s+)?|\d+\.\s+)/, '');
        items.push({ type: kind === 'taskList' ? 'taskItem' : 'listItem', ...(kind === 'taskList' ? { attrs: { checked } } : {}), content: [{ type: 'paragraph', content: text(body) }] });
      }
      out.push({ type: kind, content: items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*[-*]\s|\s*\d+\.\s)/.test(lines[i])) para.push(lines[i++].trim());
    out.push({ type: 'paragraph', content: text(para.join(' ')) });
  }
  return { type: 'doc', content: out };
}

/** SKILL.md: o cabeçalho com nome e descrição e o corpo em Markdown. */
export function parseSkillFile(raw: string) {
  const md = raw.replace(/\r\n/g, '\n');
  const front = md.match(/^---\n([\s\S]*?)\n---\n?/);
  const lines = front?.[1].split('\n') ?? [];
  const field = (k: string) => {
    const at = lines.findIndex((l) => l.startsWith(`${k}:`));
    if (at < 0) return '';
    const value = lines[at].slice(k.length + 1).trim();
    // Bloco YAML ("description: >" ou "|"): as linhas recuadas seguintes formam o valor.
    if (/^[>|][-+]?$/.test(value)) {
      const block: string[] = [];
      for (let i = at + 1; i < lines.length && (/^\s/.test(lines[i]) || !lines[i].trim()); i++) block.push(lines[i].trim());
      return block.join(value.startsWith('>') ? ' ' : '\n').replace(/\s+$/, '').replace(/ {2,}/g, ' ');
    }
    return value.replace(/^["']|["']$/g, '');
  };
  return { name: field('name'), description: field('description'), body: front ? md.slice(front[0].length) : md };
}

export function skillFile(name: string, description: string, body: string) {
  const slug = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill';
  return { slug, text: `---\nname: ${slug}\ndescription: ${description.replace(/\n/g, ' ')}\n---\n\n${body}` };
}
