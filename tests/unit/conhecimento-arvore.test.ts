import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createKnowledgePage, updatePageMeta } from '@/app/(app)/conhecimento/actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { DAVI, actAs } from '../support/actor';

const page = async (id: number) => (await db.select().from(s.pages).where(eq(s.pages.id, id)))[0];
const env = async (name: string, kind: 'empresa' | 'departamento' | 'pessoal') => (await db.select().from(s.environments).where(and(eq(s.environments.name, name), eq(s.environments.kind, kind))))[0];

/** Cria pela ação de verdade, que termina mandando para a página nova. */
async function create(input: Parameters<typeof createKnowledgePage>[0]) {
  const redirectTo = await createKnowledgePage(input).then(
    () => '',
    (e: { redirectTo?: string }) => e.redirectTo ?? '',
  );
  return page(Number(redirectTo.split('/').pop()));
}

describe('árvore do Conhecimento', () => {
  it('subpágina nasce na área da mãe; mover a mãe do Pessoal para a Operação leva as filhas', async () => {
    await actAs(DAVI);
    const personal = await env('Pessoal', 'pessoal');
    const op = await env('Operação', 'departamento');
    const mother = await create({ title: 'Guia', areaId: personal.id });
    const child = await create({ title: 'Parte 1', parentId: mother.id });
    const grandchild = await create({ title: 'Detalhe', parentId: child.id });
    expect(child).toMatchObject({ environmentId: personal.id, parentId: mother.id, kind: mother.kind });

    expect(await updatePageMeta(mother.id, { areaId: op.id })).toEqual({ ok: true });
    for (const p of [mother, child, grandchild]) expect((await page(p.id)).environmentId).toBe(op.id);
    expect((await page(grandchild.id)).parentId).toBe(child.id);
  });

  it('pôr dentro de outra página leva para a área dela e recusa pôr dentro de si mesma', async () => {
    await actAs(DAVI);
    const personal = await env('Pessoal', 'pessoal');
    const echo = await env('Echo', 'empresa');
    const host = await create({ title: 'Manual da Echo', areaId: echo.id });
    const loose = await create({ title: 'Rascunho solto', areaId: personal.id });
    const inner = await create({ title: 'Dentro do rascunho', parentId: loose.id });

    expect(await updatePageMeta(loose.id, { parentId: inner.id })).toMatchObject({ ok: false });
    expect(await updatePageMeta(loose.id, { parentId: host.id })).toEqual({ ok: true });
    expect(await page(loose.id)).toMatchObject({ environmentId: echo.id, parentId: host.id });
    expect((await page(inner.id)).environmentId).toBe(echo.id);

    expect(await updatePageMeta(loose.id, { areaId: personal.id })).toEqual({ ok: true });
    expect(await page(loose.id)).toMatchObject({ environmentId: personal.id, parentId: null });
  });
});
