import { syncPaymentById } from '@/lib/asaas';
import { reply, same, systemActor } from '@/lib/webhooks';

export const dynamic = 'force-dynamic';

/** Aviso do Asaas sobre cobrança. Confere o token e relê a cobrança na API. */
export async function POST(request: Request) {
  if (!same(request.headers.get('asaas-access-token'), process.env.ASAAS_WEBHOOK_TOKEN)) return reply(401, 'Token inválido.');
  const body = (await request.json().catch(() => null)) as { event?: string; payment?: { id?: string } } | null;
  if (!body?.event?.startsWith('PAYMENT_') || !body.payment?.id) return reply(200, `Ignorado: ${body?.event ?? 'sem evento'}.`);
  try {
    return reply(200, await syncPaymentById(body.payment.id, await systemActor()));
  } catch (e) {
    // shortcut: 500 faz o Asaas reenviar, mas 15 falhas seguidas pausam a fila; o botão de sincronizar cobre.
    return reply(500, e instanceof Error ? e.message : 'Falhou.');
  }
}
