'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';

import { saveTransfer, type Result } from '@/app/(app)/financeiro/actions';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Button, Field, Input, cx } from '@/components/ui';
import { money, todayISO } from '@/lib/format';
import { FinAccountSelect } from './FinanceProvider';
import { onForm } from '@/components/form-submit';

export type Balance = { id: number; name: string; kind: string; balanceCents: number };

/**
 * Saldo de cada conta e o botão de transferir: repasse do Asaas para o banco,
 * pagamento da fatura do cartão. Transferência muda saldo, não resultado.
 */
export function AccountsCard({ balances }: { balances: Balance[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-card bg-surface shadow-surface">
      <header className="flex items-center justify-between px-6 pt-5 pb-2">
        <h2 className="text-[12.5px] text-fg-3">Contas</h2>
        <Button variant="ghost" size="sm" className="-mr-3" onClick={() => setOpen(true)}>
          Transferir
        </Button>
      </header>
      <ul className="px-3 pb-3">
        {balances.map((b) => (
          <li key={b.id} className="flex min-h-10 items-center justify-between gap-3 px-3 text-[13.5px]">
            <span className="truncate">{b.name}</span>
            <span className={cx('font-semibold tabular-nums', b.balanceCents < 0 && 'text-bad')}>{money(b.balanceCents)}</span>
          </li>
        ))}
      </ul>
      {open ? <TransferSheet balances={balances} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

function TransferSheet({ balances, onClose }: { balances: Balance[]; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [state, action, pending] = useActionState<Result | null, FormData>(saveTransfer, null);
  useEffect(() => {
    if (state?.ok) {
      toast('Transferência registrada');
      router.refresh();
      onClose();
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const asaas = balances.find((b) => b.kind === 'asaas');
  const bank = balances.find((b) => b.kind === 'banco');
  return (
    <Sheet open onClose={onClose} title="Transferir entre contas" description="Repasse do Asaas para o banco ou pagamento da fatura do cartão. Não entra no resultado.">
      <form onSubmit={onForm(action)} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="De" htmlFor="fromId">
            <FinAccountSelect name="fromId" id="fromId" value={asaas?.id} />
          </Field>
          <Field label="Para" htmlFor="toId">
            <FinAccountSelect name="toId" id="toId" value={bank?.id} />
          </Field>
          <Field label="Valor" htmlFor="t-amount">
            <Input id="t-amount" name="amount" inputMode="decimal" placeholder="0,00" required className="tabular-nums" data-autofocus />
          </Field>
          <Field label="Data" htmlFor="t-on">
            <Input id="t-on" name="on" type="date" defaultValue={todayISO()} required />
          </Field>
        </div>
        <Field label="Observação" htmlFor="t-note">
          <Input id="t-note" name="note" placeholder="Fatura de novembro" />
        </Field>
        {state && !state.ok ? <p role="alert" className="text-[12.5px] text-bad">{state.error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? 'Salvando…' : 'Transferir'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
