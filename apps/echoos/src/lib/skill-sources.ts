import 'server-only';

/** Arquivos da pasta da skill, pelo caminho relativo à pasta. */
export type SkillFolder = Record<string, Uint8Array>;
type Fetch = typeof fetch;

export const SKILL_LIMITS = { files: 100, bytes: 5_000_000 };

type Source =
  | { host: 'github'; owner: string; repo: string; ref: string; path: string }
  | { host: 'huggingface'; kind: 'models' | 'datasets' | 'spaces'; repo: string; ref: string; path: string };

/**
 * Entende o link de uma pasta (ou do SKILL.md) no GitHub ou no Hugging Face.
 * Só esses dois sites: o servidor nunca busca um endereço qualquer.
 */
export function parseSkillUrl(raw: string): Source | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const folder = (rest: string[]) => rest.join('/').replace(/\/?SKILL\.md$/i, '');
  if (url.hostname === 'github.com' && parts.length >= 2) {
    const [owner, repo, mode, ref, ...rest] = parts;
    if (mode && mode !== 'tree' && mode !== 'blob') return null;
    return { host: 'github', owner, repo: repo.replace(/\.git$/, ''), ref: ref ?? 'HEAD', path: folder(rest) };
  }
  if (url.hostname === 'huggingface.co' && parts.length >= 2) {
    const kind = parts[0] === 'datasets' || parts[0] === 'spaces' ? parts[0] : 'models';
    const [owner, name, mode, ref, ...rest] = kind === 'models' ? parts : parts.slice(1);
    if (!owner || !name || (mode && mode !== 'tree' && mode !== 'blob')) return null;
    return { host: 'huggingface', kind, repo: `${owner}/${name}`, ref: ref ?? 'main', path: folder(rest) };
  }
  return null;
}

class SkillSourceError extends Error {}

async function getJson(fetcher: Fetch, url: string) {
  const res = await fetcher(url, { headers: { accept: 'application/json' } });
  if (res.status === 404) throw new SkillSourceError('Não achei esse repositório ou pasta. Confira o link e se ele é público.');
  if (!res.ok) throw new SkillSourceError(`O site respondeu com erro ${res.status}. Tente de novo em alguns minutos.`);
  return res.json();
}

/** Lista os arquivos da pasta (caminhos completos no repositório) e diz onde baixar cada um. */
async function listFiles(source: Source, fetcher: Fetch): Promise<Array<{ path: string; size: number; download: string }>> {
  const prefix = source.path ? `${source.path}/` : '';
  if (source.host === 'github') {
    const base = `https://api.github.com/repos/${source.owner}/${source.repo}`;
    const tree = (await getJson(fetcher, `${base}/git/trees/${encodeURIComponent(source.ref)}?recursive=1`)) as { tree: Array<{ path: string; type: string; size?: number }> };
    return tree.tree
      .filter((e) => e.type === 'blob' && e.path.startsWith(prefix))
      .map((e) => ({ path: e.path, size: e.size ?? 0, download: `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${source.ref}/${e.path.split('/').map(encodeURIComponent).join('/')}` }));
  }
  const at = source.kind === 'models' ? '' : `${source.kind}/`;
  const list = (await getJson(fetcher, `https://huggingface.co/api/${source.kind}/${source.repo}/tree/${encodeURIComponent(source.ref)}${source.path ? `/${source.path}` : ''}?recursive=true`)) as Array<{ type: string; path: string; size?: number }>;
  return list
    .filter((e) => e.type === 'file')
    .map((e) => ({ path: e.path, size: e.size ?? 0, download: `https://huggingface.co/${at}${source.repo}/resolve/${encodeURIComponent(source.ref)}/${e.path.split('/').map(encodeURIComponent).join('/')}` }));
}

/** Baixa a pasta da skill. Devolve erro legível em vez de lançar. */
export async function fetchSkillFolder(raw: string, fetcher: Fetch = fetch): Promise<{ ok: true; files: SkillFolder; source: string } | { ok: false; error: string }> {
  const source = parseSkillUrl(raw);
  if (!source) return { ok: false, error: 'Use o link de uma pasta de skill no GitHub ou no Hugging Face.' };
  try {
    const all = await listFiles(source, fetcher);
    const prefix = source.path ? `${source.path}/` : '';
    if (!all.some((f) => f.path === `${prefix}SKILL.md`)) return { ok: false, error: 'Essa pasta não tem um SKILL.md. Use o link da pasta da skill.' };
    if (all.length > SKILL_LIMITS.files) return { ok: false, error: `A pasta tem ${all.length} arquivos. O limite é ${SKILL_LIMITS.files}.` };
    if (all.reduce((n, f) => n + f.size, 0) > SKILL_LIMITS.bytes) return { ok: false, error: 'A pasta passa de 5 MB.' };
    const files: SkillFolder = {};
    for (const f of all) {
      const res = await fetcher(f.download);
      if (!res.ok) throw new SkillSourceError(`Não consegui baixar ${f.path}.`);
      files[f.path.slice(prefix.length)] = new Uint8Array(await res.arrayBuffer());
    }
    return { ok: true, files, source: raw.trim() };
  } catch (e) {
    return { ok: false, error: e instanceof SkillSourceError ? e.message : 'Não consegui falar com o site. Tente de novo em alguns minutos.' };
  }
}
