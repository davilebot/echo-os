import { saveFicha } from '@/lib/handoff';
import { hmac, reply, same } from '@/lib/webhooks';

export const dynamic = 'force-dynamic';

type Field = { label?: string; value?: unknown; options?: Array<{ id: string; text: string }> };

/** Valor de uma resposta do Tally como texto: escolhas viram o texto da opção. */
function text(f: Field): string {
  const v = f.value;
  if (v === null || v === undefined) return '';
  const pick = (x: unknown) => f.options?.find((o) => o.id === x)?.text ?? String(x);
  if (Array.isArray(v)) return v.map(pick).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return f.options ? pick(v) : String(v);
}

/** Resposta nova da ficha cadastral. Assinatura Tally-Signature: HMAC SHA256 em base64. */
export async function POST(request: Request) {
  const raw = await request.text();
  const secret = process.env.TALLY_SIGNING_SECRET;
  const signature = request.headers.get('tally-signature');
  let body: { eventType?: string; data?: { submissionId?: string; responseId?: string; createdAt?: string; fields?: Field[] } };
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400, 'JSON inválido.');
  }
  // O exemplo do Tally assina o JSON reserializado; aceita os dois para não depender disso.
  if (!secret || !(same(signature, hmac(secret, raw, 'base64')) || same(signature, hmac(secret, JSON.stringify(body), 'base64')))) return reply(401, 'Assinatura inválida.');
  if (body.eventType !== 'FORM_RESPONSE' || !body.data) return reply(200, 'Ignorado.');
  const id = body.data.submissionId ?? body.data.responseId;
  if (!id) return reply(400, 'Resposta sem id.');
  const answers: Record<string, string> = {};
  for (const f of body.data.fields ?? []) {
    const value = text(f).trim();
    // Pergunta repetida no formulário ganha " (2)", como no CSV exportado.
    if (f.label && value) answers[f.label in answers ? `${f.label} (2)` : f.label] = value;
  }
  const at = new Date(body.data.createdAt ?? Date.now());
  await saveFicha(id, Number.isNaN(at.getTime()) ? new Date() : at, answers);
  return reply(200, 'Ficha recebida.');
}
