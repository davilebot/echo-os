'use server';

import { and, desc, eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { auditLog, environments, pageVersions, pages, skillFiles } from '@/db/schema';
import { canConfigure, canSeePage } from '@/lib/access';
import { markdownToDoc, parseSkillFile } from '@/lib/markdown';
import { getMe } from '@/lib/session';
import { SKILL_LIMITS, fetchSkillFolders, type SkillFolder } from '@/lib/skill-sources';

type Result = { ok: true } | { ok: false; error: string };

async function pageFor(pageId: number) {
  const me = await getMe();
  const [row] = await db.select({ page: pages, env: environments }).from(pages).leftJoin(environments, eq(environments.id, pages.environmentId)).where(eq(pages.id, pageId));
  if (!row || !(await canSeePage(me, pageId))) return { me, row: null };
  return { me, row };
}

/** Skill da empresa é oficial: só a diretoria publica ou descontinua. */
const needsDirector = (row: { page: typeof pages.$inferSelect; env: typeof environments.$inferSelect | null }) => row.page.kind === 'skill' && row.env?.kind === 'empresa';

/** Publica o que está na página como nova versão. O texto continua editável; a versão fica congelada. */
export async function publishPage(pageId: number, note: string): Promise<Result & { number?: number }> {
  const { me, row } = await pageFor(pageId);
  if (!row) return { ok: false, error: 'Página não encontrada.' };
  if (needsDirector(row) && !canConfigure(me)) return { ok: false, error: 'Só a diretoria publica a versão oficial de uma skill da Echo.' };
  const number = await db.transaction(async (tx) => {
    const [last] = await tx.select({ number: pageVersions.number, content: pageVersions.content, title: pageVersions.title }).from(pageVersions).where(eq(pageVersions.pageId, pageId)).orderBy(desc(pageVersions.number)).limit(1).for('update');
    // Publicar de novo sem mudança não cria versão repetida.
    if (last && last.title === row.page.title && JSON.stringify(last.content) === JSON.stringify(row.page.content)) return last.number;
    const next = (last?.number ?? 0) + 1;
    await tx.insert(pageVersions).values({ pageId, number: next, title: row.page.title, content: row.page.content, authorId: me.id, published: true });
    await tx.update(pages).set({ status: 'vigente' }).where(eq(pages.id, pageId));
    await tx.insert(auditLog).values({ entityType: 'pagina', entityId: pageId, field: 'versao_publicada', after: (note.trim() || next) as never, actorId: me.id });
    return next;
  });
  revalidatePath(`/paginas/${pageId}`);
  revalidatePath('/conhecimento');
  return { ok: true, number };
}

export async function discontinuePage(pageId: number): Promise<Result> {
  const { me, row } = await pageFor(pageId);
  if (!row) return { ok: false, error: 'Página não encontrada.' };
  if ((needsDirector(row) || row.env?.kind !== 'pessoal') && !canConfigure(me) && row.page.ownerId !== me.id) return { ok: false, error: 'Só o dono da página ou a diretoria descontinua.' };
  await db.update(pages).set({ status: 'descontinuada' }).where(eq(pages.id, pageId));
  await db.insert(auditLog).values({ entityType: 'pagina', entityId: pageId, field: 'descontinuada', actorId: me.id });
  revalidatePath(`/paginas/${pageId}`);
  revalidatePath('/conhecimento');
  return { ok: true };
}

/** Traz o texto de uma versão de volta para a página. Não publica: a pessoa revisa e publica. */
export async function restoreVersion(versionId: number): Promise<Result> {
  const [version] = await db.select().from(pageVersions).where(eq(pageVersions.id, versionId));
  if (!version) return { ok: false, error: 'Versão não encontrada.' };
  const { me, row } = await pageFor(version.pageId);
  if (!row) return { ok: false, error: 'Página não encontrada.' };
  await db.update(pages).set({ title: version.title, content: version.content, updatedAt: new Date(), updatedById: me.id }).where(eq(pages.id, version.pageId));
  await db.insert(auditLog).values({ entityType: 'pagina', entityId: version.pageId, field: 'versao_restaurada', after: version.number as never, actorId: me.id });
  revalidatePath(`/paginas/${version.pageId}`);
  return { ok: true };
}

/** Grava a skill: o SKILL.md vira a página (rascunho na Echo) e os outros arquivos ficam guardados com ela. */
async function saveSkill(folder: SkillFolder, origin: string): Promise<Result & { pageId?: number }> {
  const me = await getMe();
  const main = folder['SKILL.md'];
  if (!main) return { ok: false, error: 'Não achei o SKILL.md.' };
  const paths = Object.keys(folder).filter((p) => p !== 'SKILL.md');
  if (paths.length + 1 > SKILL_LIMITS.files) return { ok: false, error: `O pacote tem arquivos demais (máximo ${SKILL_LIMITS.files}).` };
  if (Object.values(folder).reduce((n, b) => n + b.length, 0) > SKILL_LIMITS.bytes) return { ok: false, error: 'O pacote passa de 5 MB.' };
  const { name, description, body } = parseSkillFile(strFromU8(main));
  if (!name) return { ok: false, error: 'O SKILL.md precisa de um cabeçalho com name.' };
  const doc = markdownToDoc([description, body].filter(Boolean).join('\n\n'));
  const [env] = await db.select().from(environments).where(eq(environments.kind, 'empresa')).limit(1);
  if (!env) return { ok: false, error: 'Não há ambiente da Echo para receber a skill.' };
  const [dup] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.environmentId, env.id), eq(pages.kind, 'skill'), eq(pages.title, name)));
  if (dup) return { ok: false, error: `Já existe a skill "${name}". Abra a página dela para atualizar.` };
  const pageId = await db.transaction(async (tx) => {
    const [page] = await tx.insert(pages).values({ environmentId: env.id, title: name, kind: 'skill', status: 'rascunho', ownerId: me.id, updatedById: me.id, content: doc }).returning({ id: pages.id });
    if (paths.length) await tx.insert(skillFiles).values(paths.map((path) => ({ pageId: page.id, path, size: folder[path].length, content: Buffer.from(folder[path]) })));
    await tx.insert(auditLog).values({ entityType: 'pagina', entityId: page.id, field: 'skill_importada', after: origin as never, actorId: me.id });
    return page.id;
  });
  revalidatePath('/conhecimento');
  return { ok: true, pageId };
}

/** Importa uma skill enviada: um SKILL.md solto ou um .zip com a pasta da skill. */
export async function importSkill(form: FormData): Promise<Result & { pageId?: number }> {
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false, error: 'Escolha o arquivo da skill (.md ou .zip).' };
  if (file.size > 900_000) return { ok: false, error: 'Arquivo grande demais para enviar (máximo 900 KB). Use o link do GitHub ou do Hugging Face.' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!file.name.toLowerCase().endsWith('.zip')) return saveSkill({ 'SKILL.md': bytes }, file.name);
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    return { ok: false, error: 'Não consegui abrir o .zip.' };
  }
  const names = Object.keys(entries).filter((n) => !n.endsWith('/') && !n.startsWith('__MACOSX/'));
  const main = names.filter((n) => n.split('/').pop() === 'SKILL.md').sort((a, b) => a.length - b.length)[0];
  if (!main) return { ok: false, error: 'O .zip não tem um SKILL.md.' };
  const root = main.slice(0, -'SKILL.md'.length);
  const folder: SkillFolder = {};
  for (const n of names) if (n.startsWith(root)) folder[n.slice(root.length)] = entries[n];
  return saveSkill(folder, file.name);
}

/**
 * Importa pelo link do GitHub ou do Hugging Face (repositório público): a pasta de uma
 * skill ou um repositório com várias. Skill que já existe fica como está.
 */
export async function importSkillFromUrl(url: string): Promise<Result & { pageId?: number; imported?: string[]; skipped?: string[] }> {
  const fetched = await fetchSkillFolders(url);
  if (!fetched.ok) return fetched;
  const imported: Array<{ id: number; name: string }> = [];
  const skipped: string[] = [];
  for (const skill of fetched.skills) {
    const r = await saveSkill(skill.files, skill.source);
    const name = parseSkillFile(strFromU8(skill.files['SKILL.md'])).name;
    if (r.ok) imported.push({ id: r.pageId!, name });
    else if (fetched.skills.length === 1) return r;
    else skipped.push(name || r.error);
  }
  if (!imported.length) return { ok: false, error: `Nada novo para importar. Já estão no Conhecimento: ${skipped.join(', ')}.` };
  return { ok: true, pageId: imported.length === 1 ? imported[0].id : undefined, imported: imported.map((i) => i.name), skipped };
}
