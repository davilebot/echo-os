import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { importSkill, publishPage, restoreVersion } from '@/app/(app)/knowledge-actions';
import { GET as exportar } from '@/app/(app)/paginas/[id]/exportar/route';
import { db } from '@/db';
import * as s from '@/db/schema';
import { docToMarkdown, markdownToDoc } from '@/lib/markdown';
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
  it('importa um .zip com SKILL.md como rascunho, lista os arquivos do pacote e exporta de volta', async () => {
    await actAs(LUIZ);
    const zip = zipSync({ 'prospeccao-b2b/SKILL.md': strToU8(SKILL), 'prospeccao-b2b/exemplos/abordagem.md': strToU8('oi') });
    const r = await importSkill(fileOf('skill.zip', zip));
    expect(r).toMatchObject({ ok: true });
    const page = (await db.select().from(s.pages).where(eq(s.pages.id, r.pageId!)))[0];
    expect(page).toMatchObject({ kind: 'skill', status: 'rascunho', title: 'prospeccao-b2b' });
    expect(docToMarkdown(page.content)).toContain('- exemplos/abordagem.md');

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
  });

  it('recusa .zip sem SKILL.md e skill repetida', async () => {
    await actAs(DAVI);
    expect((await importSkill(fileOf('x.zip', zipSync({ 'a.txt': strToU8('a') })))).ok).toBe(false);
    const other = SKILL.replace('name: prospeccao-b2b', 'name: follow-up');
    expect((await importSkill(fileOf('SKILL.md', other))).ok).toBe(true);
    expect((await importSkill(fileOf('SKILL.md', other))).ok).toBe(false);
  });
});
