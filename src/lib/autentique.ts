import 'server-only';

import { z } from 'zod';

import type { Signer } from '@/db/schema';

/*
 * Leitura do Autentique. O caminho principal é o webhook (o aviso já traz
 * signatários e o link do PDF); a API GraphQL v2 é opcional, para busca e
 * conferência, e só é usada com AUTENTIQUE_TOKEN. Nada é criado nem assinado por aqui.
 */

const ENDPOINT = 'https://api.autentique.com.br/v2/graphql';

function token() {
  const t = process.env.AUTENTIQUE_TOKEN;
  if (!t) throw new Error('Configure a chave AUTENTIQUE_TOKEN para buscar contratos no Autentique.');
  return t;
}

async function gql<T extends z.ZodTypeAny>(query: string, variables: Record<string, unknown>, shape: T): Promise<z.infer<T>> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`O Autentique respondeu ${res.status}.`);
  const body = z.object({ data: shape.nullish(), errors: z.array(z.object({ message: z.string() })).nullish() }).parse(await res.json());
  if (body.errors?.length || !body.data) throw new Error(`O Autentique recusou a consulta: ${body.errors?.[0]?.message ?? 'sem dados'}.`);
  return body.data;
}

const Signature = z.object({
  name: z.string().nullish(),
  email: z.string().nullish(),
  action: z.object({ name: z.string() }).nullish(),
  signed: z.object({ created_at: z.string() }).nullish(),
});
const Doc = z.object({ id: z.string(), name: z.string(), created_at: z.string(), signatures: z.array(Signature) });

export type AutentiqueDoc = { id: string; name: string; createdOn: string; signedOn: string | null; signers: string[] };

/** Concluído quando todo mundo que precisava assinar assinou. */
export function readDoc(d: z.infer<typeof Doc>): AutentiqueDoc {
  const signers = d.signatures.filter((s) => (s.action?.name ?? 'SIGN') === 'SIGN');
  const done = signers.length > 0 && signers.every((s) => s.signed);
  return {
    id: d.id,
    name: d.name,
    createdOn: d.created_at.slice(0, 10),
    signedOn: done ? signers.map((s) => s.signed!.created_at.slice(0, 10)).sort().at(-1)! : null,
    signers: signers.map((s) => s.name || s.email || '').filter(Boolean),
  };
}

const fold = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Documentos mais recentes cujo nome ou signatário contém o texto buscado. */
export async function searchDocuments(text: string): Promise<AutentiqueDoc[]> {
  const q = fold(text.trim());
  const out: AutentiqueDoc[] = [];
  // shortcut: olha só os 300 documentos mais recentes (5 páginas); se não achar contrato antigo, aumentar.
  for (let page = 1; page <= 5 && out.length < 20; page++) {
    const data = await gql(
      `query($page: Int!) { documents(limit: 60, page: $page) { data { id name created_at signatures { name email action { name } signed { created_at } } } } }`,
      { page },
      z.object({ documents: z.object({ data: z.array(Doc) }) }),
    );
    for (const d of data.documents.data.map(readDoc)) {
      if (!q || fold(`${d.name} ${d.signers.join(' ')}`).includes(q)) out.push(d);
    }
    if (data.documents.data.length < 60) break;
  }
  return out.slice(0, 20);
}

/** O PDF assinado (ou o original, se ainda falta assinatura), pedido na hora para o link nunca vencer. */
export async function documentFile(id: string): Promise<{ name: string; pdf: Response }> {
  const data = await gql(
    // O id entra no texto porque o tipo do argumento muda entre versões da API; a rota já validou o formato.
    `query { document(id: "${id}") { name files { original signed } } }`,
    {},
    z.object({ document: z.object({ name: z.string(), files: z.object({ original: z.string().nullish(), signed: z.string().nullish() }) }) }),
  );
  const url = data.document.files.signed ?? data.document.files.original;
  if (!url) throw new Error('O Autentique não devolveu o arquivo deste documento.');
  const pdf = await fetch(url, { headers: { Authorization: `Bearer ${token()}` }, cache: 'no-store' });
  if (!pdf.ok || !pdf.body) throw new Error(`O Autentique respondeu ${pdf.status} ao baixar o PDF.`);
  return { name: data.document.name, pdf };
}

/** Documento assinado como o EchoOS guarda: quem assinou e o link do PDF assinado. */
export type SignedDoc = { id: string; name: string; signedOn: string | null; people: Signer[]; signedUrl: string | null };

// O aviso e a API mudam de forma entre versões: ação vem como texto ou objeto, assinatura como data ou objeto.
const Loose = z.object({
  id: z.coerce.string(),
  name: z.string().default('Contrato'),
  files: z.object({ signed: z.string().nullish(), original: z.string().nullish() }).nullish(),
  signatures: z.array(
    z.object({
      name: z.string().nullish(),
      email: z.string().nullish(),
      action: z.union([z.string(), z.object({ name: z.string() })]).nullish(),
      signed: z.union([z.string(), z.object({ created_at: z.string() })]).nullish(),
      user: z.object({ name: z.string().nullish(), email: z.string().nullish(), phone: z.string().nullish(), cpf: z.string().nullish(), cnpj: z.string().nullish(), company: z.string().nullish() }).nullish(),
    }),
  ),
});

const digits = (v: string | null | undefined) => v?.replace(/\D/g, '') || null;

/** Concluído quando todo signatário (fora testemunhas e aprovadores) assinou. Aceita o aviso do webhook ou a resposta da API. */
export function readSignedDoc(raw: unknown): SignedDoc | null {
  const parsed = Loose.safeParse(raw);
  if (!parsed.success) return null;
  const d = parsed.data;
  const signers = d.signatures.filter((s) => {
    const action = typeof s.action === 'string' ? s.action : s.action?.name;
    return (action ?? 'SIGN').toUpperCase() === 'SIGN';
  });
  const at = (s: (typeof signers)[number]) => (typeof s.signed === 'string' ? s.signed : s.signed?.created_at) ?? null;
  const done = signers.length > 0 && signers.every((s) => at(s));
  return {
    id: d.id,
    name: d.name,
    signedOn: done ? signers.map((s) => at(s)!.slice(0, 10)).sort().at(-1)! : null,
    people: signers.map((s) => ({
      name: s.user?.name || s.name || s.user?.email || s.email || 'Sem nome',
      email: (s.user?.email || s.email || null)?.toLowerCase() ?? null,
      phone: s.user?.phone ?? null,
      cpf: digits(s.user?.cpf),
      cnpj: digits(s.user?.cnpj),
      company: s.user?.company ?? null,
    })),
    signedUrl: d.files?.signed ?? null,
  };
}

/** Um documento pela API (só quando há AUTENTIQUE_TOKEN). Se a API recusar os campos de CPF e CNPJ, cai para os básicos. */
export async function getDocument(id: string): Promise<SignedDoc> {
  if (!/^[\w-]{8,80}$/.test(id)) throw new Error('Id de documento inválido.');
  const ask = (user: string) =>
    gql(`query { document(id: "${id}") { id name created_at files { signed } signatures { name email action { name } signed { created_at } ${user} } } }`, {}, z.object({ document: z.unknown() }));
  const data = await ask('user { name email phone cpf cnpj company }').catch(() => ask(''));
  const doc = readSignedDoc(data.document);
  if (!doc) throw new Error('O Autentique devolveu um documento em formato inesperado.');
  return doc;
}

/** Baixa o PDF pelo link do aviso. O link costuma abrir sem chave; com AUTENTIQUE_TOKEN tenta de novo autenticado. */
export async function fetchPdf(url: string): Promise<Response> {
  if (!url.startsWith('https://')) throw new Error('Link de PDF inválido.');
  let res = await fetch(url, { cache: 'no-store' });
  const t = process.env.AUTENTIQUE_TOKEN;
  if (!res.ok && t) res = await fetch(url, { headers: { Authorization: `Bearer ${t}` }, cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error(`O Autentique respondeu ${res.status} ao baixar o PDF.`);
  return res;
}

/** Documentos mais recentes concluídos, para a conferência que cobre webhook perdido. */
export async function recentFinished(pages = 2): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; page <= pages; page++) {
    const data = await gql(
      `query($page: Int!) { documents(limit: 60, page: $page) { data { id name created_at signatures { name email action { name } signed { created_at } } } } }`,
      { page },
      z.object({ documents: z.object({ data: z.array(Doc) }) }),
    );
    ids.push(...data.documents.data.map(readDoc).filter((d) => d.signedOn).map((d) => d.id));
    if (data.documents.data.length < 60) break;
  }
  return ids;
}
