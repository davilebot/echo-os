'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { syncAsaasNow } from '@/app/(app)/financeiro/actions';
import { Button } from '@/components/ui';
import { useToast } from '@/components/toast';

/** Puxa clientes e cobranças do Asaas. Mostra quem tem cobrança lá mas não foi ligado por CNPJ. */
export function AsaasSync() {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const r = await syncAsaasNow();
            if (!r.ok) return setNote(r.error);
            toast(`${r.payments} ${r.payments === 1 ? 'cobrança atualizada' : 'cobranças atualizadas'} do Asaas`);
            setNote(r.unlinked.length ? `Sem CNPJ correspondente no EchoOS: ${r.unlinked.join(', ')}.` : null);
            router.refresh();
          })
        }
      >
        {busy ? 'Sincronizando…' : 'Sincronizar com o Asaas'}
      </Button>
      {note ? <p role="status" className="max-w-[420px] text-right text-[12.5px] text-fg-3">{note}</p> : null}
    </div>
  );
}
