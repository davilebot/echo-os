import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { handoffs } from '@/db/schema';
import { documentFile, fetchPdf } from '@/lib/autentique';
import { getMe } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Link estável do contrato assinado: abre o PDF guardado do aviso ou, com AUTENTIQUE_TOKEN, busca na API. O middleware exige sessão. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await getMe();
  const { id } = await params;
  if (!/^[\w-]{8,80}$/.test(id)) return new Response('Documento inválido.', { status: 400 });
  try {
    const [h] = await db.select({ title: handoffs.title, url: handoffs.signedUrl }).from(handoffs).where(eq(handoffs.autentiqueDocumentId, id));
    const { name, pdf } = h?.url ? { name: h.title, pdf: await fetchPdf(h.url) } : await documentFile(id);
    const filename = encodeURIComponent(`${name.replace(/\.pdf$/i, '')}.pdf`);
    return new Response(pdf.body, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename*=UTF-8''${filename}` } });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : 'Não foi possível abrir o contrato.', { status: 502 });
  }
}
