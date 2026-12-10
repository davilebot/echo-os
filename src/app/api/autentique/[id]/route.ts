import { documentFile } from '@/lib/autentique';
import { getMe } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Link estável do contrato assinado: busca o PDF no Autentique a cada abertura. O middleware exige sessão. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await getMe();
  const { id } = await params;
  if (!/^[\w-]{8,80}$/.test(id)) return new Response('Documento inválido.', { status: 400 });
  try {
    const { name, pdf } = await documentFile(id);
    const filename = encodeURIComponent(`${name.replace(/\.pdf$/i, '')}.pdf`);
    return new Response(pdf.body, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename*=UTF-8''${filename}` } });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : 'Não foi possível abrir o contrato.', { status: 502 });
  }
}
