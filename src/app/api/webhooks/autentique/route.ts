import { readSignedDoc } from '@/lib/autentique';
import { receiveDocument } from '@/lib/handoff';
import { hmac, reply, same } from '@/lib/webhooks';

export const dynamic = 'force-dynamic';

/**
 * Aviso do Autentique (evento document.finished). Confere o segredo da URL
 * (o botão "Autenticação" do Autentique é do plano Pro) e, se vier, a assinatura
 * HMAC. O aviso traz o documento inteiro; só sem ele (formato antigo) o
 * documento é relido na API, o que exige AUTENTIQUE_TOKEN.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!same(new URL(request.url).searchParams.get('chave'), process.env.AUTENTIQUE_WEBHOOK_SEGREDO)) return reply(401, 'Chave inválida.');
  const signature = request.headers.get('x-autentique-signature');
  const hmacSecret = process.env.AUTENTIQUE_WEBHOOK_HMAC;
  if (hmacSecret && !same(signature, hmac(hmacSecret, raw, 'hex'))) return reply(401, 'Assinatura inválida.');

  let body: { event?: unknown } & Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400, 'JSON inválido.');
  }
  const event = (body.event && typeof body.event === 'object' ? body.event : body) as { type?: string; data?: { id?: string; object?: unknown } & Record<string, unknown> };
  // Só as chaves, sem dados pessoais: serve para ajustar o leitor se o Autentique mudar o formato.
  console.info('[autentique] aviso', event.type, Object.keys(event.data ?? {}).join(','));
  if (event.type !== 'document.finished') return reply(200, `Ignorado: ${event.type ?? 'sem tipo'}.`);
  const doc = readSignedDoc(event.data) ?? readSignedDoc(event.data?.object);
  const id = doc?.id ?? event.data?.id;
  if (!id) return reply(400, 'Aviso sem id de documento.');
  try {
    return reply(200, await receiveDocument(doc ?? String(id)));
  } catch (e) {
    // 500 faz o Autentique tentar de novo; a conferência cobre se ele desistir.
    return reply(500, e instanceof Error ? e.message : 'Falhou.');
  }
}
