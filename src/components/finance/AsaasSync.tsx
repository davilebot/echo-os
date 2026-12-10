'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { linkAsaasNow, syncAsaasNow } from '@/app/(app)/financeiro/actions';
import { Button, Select } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useFinance } from './FinanceProvider';

type Outcome = Awaited<ReturnType<typeof syncAsaasNow>>;

/** Puxa clientes e cobranças do Asaas. Quem tem cobrança lá mas não bateu pelo CNPJ pode ser ligado aqui. */
export function AsaasSync() {
  const router = useRouter();
  const toast = useToast();
  const { options } = useFinance();
  const [error, setError] = useState<string | null>(null);
  const [unlinked, setUnlinked] = useState<Array<{ id: string; name: string }>>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();

  const run = (call: () => Promise<Outcome>) =>
    start(async () => {
      const r = await call();
      if (!r.ok) return setError(r.error);
      setError(null);
      toast(`${r.payments} ${r.payments === 1 ? 'cobrança atualizada' : 'cobranças atualizadas'} do Asaas`);
      setUnlinked(r.unlinked);
      router.refresh();
    });

  return (
    <div className="grid justify-items-end gap-2">
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(syncAsaasNow)}>
        {busy ? 'Sincronizando…' : 'Sincronizar com o Asaas'}
      </Button>
      {error ? <p role="alert" className="max-w-[420px] text-right text-[12.5px] text-bad">{error}</p> : null}
      {unlinked.length ? (
        <div className="grid w-full max-w-[460px] gap-2 rounded-inner bg-sunken p-3">
          <p className="text-[12.5px] text-fg-3">Estes clientes têm cobrança no Asaas, mas o CNPJ não bateu com nenhum cliente do EchoOS. Ligue cada um uma vez:</p>
          {unlinked.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px]" title={c.name}>{c.name}</span>
              <Select aria-label={`Cliente do EchoOS para ${c.name}`} value={picked[c.id] ?? ''} onChange={(e) => setPicked({ ...picked, [c.id]: e.target.value })} className="h-8 w-[180px]">
                <option value="">Escolha…</option>
                {options.clients.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </Select>
              <Button size="sm" disabled={busy || !picked[c.id]} onClick={() => run(() => linkAsaasNow(c.id, Number(picked[c.id])))}>
                Ligar
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
