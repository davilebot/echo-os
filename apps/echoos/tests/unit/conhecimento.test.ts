import { afterEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { importSkill, importSkillFromUrl, publishPage, restoreVersion } from '@/app/(app)/knowledge-actions';
import { GET as arquivo } from '@/app/(app)/paginas/[id]/arquivo/route';
import { GET as exportar } from '@/app/(app)/paginas/[id]/exportar/route';
import { db } from '@/db';
import * as s from '@/db/schema';
import { docToMarkdown, markdownToDoc } from '@/lib/markdown';
import { parseSkillUrl } from '@/lib/skill-sources';
import { DAVI, LUIZ, actAs } from '../support/actor';

const SKILL = `---
name: prospeccao-b2b
description: Monta a primeira abordagem para um lead B2B.
---

# Como usar

- Ler o ICP do cliente
- [ ] Conferir a base de exclusão

1. Escrever a mensagem
2. Revisar

\`\`\`
exemplo
\`\`\`
`;

const fileOf = (name: string, bytes: Uint8Array | string) => {
  const form = new FormData();
  form.set('file', new File([typeof bytes === 'string' ? bytes : Buffer.from(bytes)], name));
  return form;
};

async function pageByTitle(title: string) {
  const [row] = await db.select().from(s.pages).where(eq(s.pages.title, title));
  return row;
}

describe('Markdown', () => {
  it('ida e volta preserva títulos, listas, tarefas e código', () => {
    const md = docToMarkdown(markdownToDoc('# Título\n\nUm parágrafo.\n\n- a\n- b\n\n- [x] feito\n- [ ] falta\n\n1. um\n2. dois\n\n```\ncode\n```\n'));
    expect(md).toBe('# Título\n\nUm parágrafo.\n\n- a\n- b\n\n- [x] feito\n- [ ] falta\n\n1. um\n2. dois\n\n```\ncode\n```\n');
  });
});

describe('versões', () => {
  it('publicar cria versão; publicar de novo sem mudança não repete; restaurar traz o texto de volta', async () => {
    await actAs(DAVI);
    const page = await pageByTitle('Processo de kickoff');
    const first = await publishPage(page.id, '');
    expect(first).toMatchObject({ ok: true, number: 1 });
    expect(await publishPage(page.id, '')).toMatchObject({ ok: true, number: 1 });
    await db.update(s.pages).set({ content: markdownToDoc('Texto novo') }).where(eq(s.pages.id, page.id));
    expect(await publishPage(page.id, '')).toMatchObject({ ok: true, number: 2 });
    const [v1] = await db.select().from(s.pageVersions).where(and(eq(s.pageVersions.pageId, page.id), eq(s.pageVersions.number, 1)));
    expect(await restoreVersion(v1.id)).toEqual({ ok: true });
    expect((await pageByTitle('Processo de kickoff')).content).toEqual(v1.content);
  });
});

describe('skills', () => {
  it('importa um .zip com SKILL.md como rascunho, guarda os arquivos do pacote e exporta de volta', async () => {
    await actAs(LUIZ);
    const binary = new Uint8Array([0, 255, 1, 128]);
    const zip = zipSync({ 'prospeccao-b2b/SKILL.md': strToU8(SKILL), 'prospeccao-b2b/exemplos/abordagem.md': strToU8('oi'), 'prospeccao-b2b/scripts/modelo.bin': binary });
    const r = await importSkill(fileOf('skill.zip', zip));
    expect(r).toMatchObject({ ok: true });
    const page = (await db.select().from(s.pages).where(eq(s.pages.id, r.pageId!)))[0];
    expect(page).toMatchObject({ kind: 'skill', status: 'rascunho', title: 'prospeccao-b2b' });
    expect(docToMarkdown(page.content)).toContain('Conferir a base de exclusão');
    const stored = await db.select({ path: s.skillFiles.path, size: s.skillFiles.size }).from(s.skillFiles).where(eq(s.skillFiles.pageId, page.id));
    expect(stored.map((f) => f.path).sort()).toEqual(['exemplos/abordagem.md', 'scripts/modelo.bin']);
    const one = await arquivo(new Request(`http://x/paginas/${page.id}/arquivo?caminho=scripts/modelo.bin`), { params: Promise.resolve({ id: String(page.id) }) });
    expect(new Uint8Array(await one.arrayBuffer())).toEqual(binary);

    // Skill da Echo: o gestor não publica a versão oficial; a diretoria publica.
    expect((await publishPage(page.id, '')).ok).toBe(false);
    await actAs(DAVI);
    expect((await publishPage(page.id, '')).ok).toBe(true);

    const res = await exportar(new Request(`http://x/paginas/${page.id}/exportar?formato=zip`), { params: Promise.resolve({ id: String(page.id) }) });
    expect(res.headers.get('content-type')).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const skill = strFromU8(files['prospeccao-b2b/SKILL.md']);
    expect(skill).toMatch(/^---\nname: prospeccao-b2b\ndescription: Monta a primeira abordagem/);
    expect(skill).toContain('- [ ] Conferir a base de exclusão');
    expect(strFromU8(files['prospeccao-b2b/exemplos/abordagem.md'])).toBe('oi');
    expect(files['prospeccao-b2b/scripts/modelo.bin']).toEqual(binary);
  });

  it('recusa .zip sem SKILL.md e skill repetida', async () => {
    await actAs(DAVI);
    expect((await importSkill(fileOf('x.zip', zipSync({ 'a.txt': strToU8('a') })))).ok).toBe(false);
    const other = SKILL.replace('name: prospeccao-b2b', 'name: follow-up');
    expect((await importSkill(fileOf('SKILL.md', other))).ok).toBe(true);
    expect((await importSkill(fileOf('SKILL.md', other))).ok).toBe(false);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('entende links do GitHub e do Hugging Face, e recusa outros sites', () => {
    expect(parseSkillUrl('https://github.com/anthropics/skills/tree/main/skills/pdf')).toEqual({ host: 'github', owner: 'anthropics', repo: 'skills', ref: 'main', path: 'skills/pdf' });
    expect(parseSkillUrl('https://github.com/anthropics/skills/blob/main/skills/pdf/SKILL.md')).toMatchObject({ ref: 'main', path: 'skills/pdf' });
    expect(parseSkillUrl('https://github.com/dono/so-uma-skill')).toMatchObject({ ref: 'HEAD', path: '' });
    expect(parseSkillUrl('https://huggingface.co/datasets/dono/skills/tree/main/escrita')).toEqual({ host: 'huggingface', kind: 'datasets', repo: 'dono/skills', ref: 'main', path: 'escrita' });
    expect(parseSkillUrl('https://huggingface.co/dono/modelo')).toMatchObject({ kind: 'models', repo: 'dono/modelo', ref: 'main', path: '' });
    expect(parseSkillUrl('https://exemplo.com/dono/repo')).toBeNull();
    expect(parseSkillUrl('http://github.com/dono/repo')).toBeNull();
  });

  it('importa pelo link do GitHub com os arquivos da pasta, e explica quando falta o SKILL.md', async () => {
    await actAs(DAVI);
    const skill = SKILL.replace('name: prospeccao-b2b', 'name: via-github');
    const raw: Record<string, string> = { 'skills/via-github/SKILL.md': skill, 'skills/via-github/referencia.md': 'ref' };
    const fetcher = vi.fn(async (url: string) => {
      if (url.startsWith('https://api.github.com/repos/dono/repo/git/trees/main')) {
        return Response.json({ tree: [...Object.keys(raw).map((path) => ({ path, type: 'blob', size: raw[path].length })), { path: 'outra/SKILL.md', type: 'blob', size: 3 }, { path: 'skills/via-github', type: 'tree' }] });
      }
      const path = url.replace('https://raw.githubusercontent.com/dono/repo/main/', '');
      return raw[path] !== undefined ? new Response(raw[path]) : new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetcher);
    const r = await importSkillFromUrl('https://github.com/dono/repo/tree/main/skills/via-github');
    expect(r).toMatchObject({ ok: true });
    const stored = await db.select({ path: s.skillFiles.path }).from(s.skillFiles).where(eq(s.skillFiles.pageId, r.pageId!));
    expect(stored.map((f) => f.path)).toEqual(['referencia.md']);
    // Não baixou nada fora da pasta pedida.
    expect(fetcher.mock.calls.map(([u]) => u).some((u) => String(u).includes('outra/'))).toBe(false);

    const semSkill = await importSkillFromUrl('https://github.com/dono/repo/tree/main/outra-pasta');
    expect(semSkill).toMatchObject({ ok: false, error: expect.stringContaining('SKILL.md') });
  });

  it('importa pelo link do Hugging Face', async () => {
    await actAs(DAVI);
    const skill = SKILL.replace('name: prospeccao-b2b', 'name: via-hf');
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === 'https://huggingface.co/api/datasets/dono/skills/tree/main/escrita?recursive=true') return Response.json([{ type: 'directory', path: 'escrita/modelos' }, { type: 'file', path: 'escrita/SKILL.md', size: 10 }, { type: 'file', path: 'escrita/modelos/carta.txt', size: 5 }]);
      if (url === 'https://huggingface.co/datasets/dono/skills/resolve/main/escrita/SKILL.md') return new Response(skill);
      if (url === 'https://huggingface.co/datasets/dono/skills/resolve/main/escrita/modelos/carta.txt') return new Response('carta');
      return new Response('', { status: 404 });
    });
    const r = await importSkillFromUrl('https://huggingface.co/datasets/dono/skills/tree/main/escrita');
    expect(r).toMatchObject({ ok: true });
    const [file] = await db.select().from(s.skillFiles).where(eq(s.skillFiles.pageId, r.pageId!));
    expect(file.path).toBe('modelos/carta.txt');
    expect(Buffer.from(file.content).toString()).toBe('carta');
    expect(await importSkillFromUrl('https://huggingface.co/dono/nao-existe')).toMatchObject({ ok: false });
  });

  it('repositório com várias skills: importa cada pasta com SKILL.md, ignora cópias em pastas ocultas e não repete', async () => {
    await actAs(DAVI);
    const folded = (name: string) => `---\nname: ${name}\ndescription: >\n  Primeira linha da descrição\n  e a segunda.\n---\n\n# ${name}\n`;
    const raw: Record<string, string> = {
      'README.md': 'leia',
      'skills/plugin.json': '{}',
      'skills/rep-um/SKILL.md': folded('rep-um'),
      'skills/rep-dois/SKILL.md': folded('rep-dois'),
      'skills/rep-dois/refs/guia.md': 'guia',
      '.cursor/skills/rep-um/SKILL.md': folded('rep-um'),
    };
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === 'https://api.github.com/repos/dono/varias/git/trees/HEAD?recursive=1') return Response.json({ tree: Object.keys(raw).map((path) => ({ path, type: 'blob', size: raw[path].length })) });
      const path = url.replace('https://raw.githubusercontent.com/dono/varias/HEAD/', '');
      return raw[path] !== undefined ? new Response(raw[path]) : new Response('', { status: 404 });
    });
    const r = await importSkillFromUrl('https://github.com/dono/varias');
    expect(r).toMatchObject({ ok: true, imported: ['rep-um', 'rep-dois'], skipped: [] });
    const um = await pageByTitle('rep-um');
    expect(docToMarkdown(um.content)).toMatch(/^Primeira linha da descrição e a segunda\./);
    const dois = await pageByTitle('rep-dois');
    expect((await db.select({ path: s.skillFiles.path }).from(s.skillFiles).where(eq(s.skillFiles.pageId, dois.id))).map((f) => f.path)).toEqual(['refs/guia.md']);
    expect(await importSkillFromUrl('https://github.com/dono/varias')).toEqual({ ok: false, error: 'Nada novo para importar. Já estão no Conhecimento: rep-um, rep-dois.' });
  });
});
