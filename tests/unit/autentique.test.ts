import { afterEach, describe, expect, it, vi } from 'vitest';

import { searchAutentique } from '@/app/(app)/account-actions';
import { readDoc } from '@/lib/autentique';
import { DAVI, actAs } from '../support/actor';

const sig = (name: string, signedAt: string | null, action = 'SIGN') => ({ name, email: null, action: { name: action }, signed: signedAt ? { created_at: `${signedAt} 10:00:00` } : null });

afterEach(() => vi.unstubAllGlobals());

describe('Autentique', () => {
  it('concluído só quando todos os signatários assinaram; data é a da última assinatura', () => {
    expect(readDoc({ id: 'd1', name: 'Contrato', created_at: '2026-11-01 09:00:00', signatures: [sig('Echo', '2026-11-02'), sig('Cliente', '2026-11-05'), sig('Testemunha', null, 'WITNESS')] })).toMatchObject({ signedOn: '2026-11-05', signers: ['Echo', 'Cliente'] });
    expect(readDoc({ id: 'd2', name: 'Contrato', created_at: '2026-11-01 09:00:00', signatures: [sig('Echo', '2026-11-02'), sig('Cliente', null)] }).signedOn).toBeNull();
  });

  it('busca por nome do cliente sem acento e avisa quando falta a chave', async () => {
    await actAs(DAVI);
    delete process.env.AUTENTIQUE_TOKEN;
    expect(await searchAutentique('x')).toMatchObject({ ok: false, error: expect.stringContaining('AUTENTIQUE_TOKEN') });

    process.env.AUTENTIQUE_TOKEN = 'token-de-teste';
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: { documents: { data: [
      { id: 'doc_h', name: 'Contrato Horizonte Estúdio', created_at: '2026-11-01 09:00:00', signatures: [sig('Marina', '2026-11-03')] },
      { id: 'doc_a', name: 'Contrato Aurora', created_at: '2026-11-01 09:00:00', signatures: [sig('Henrique', null)] },
    ] } } }), { status: 200 }));
    const r = await searchAutentique('horizonte estudio');
    expect(r).toMatchObject({ ok: true, docs: [{ id: 'doc_h', signedOn: '2026-11-03' }] });
  });
});
