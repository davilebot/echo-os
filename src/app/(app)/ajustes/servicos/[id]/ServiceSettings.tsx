'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { createRoutine, updateService } from '@/app/(app)/service-actions';
import { useToast } from '@/components/toast';
import { Button, EmptyState } from '@/components/ui';
import type { Billing } from '@/db/schema';

const field = 'h-9 w-full rounded-ctl bg-sunken px-3 text-[13px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';

export function ServiceSettings({ service, spaces }: { service: { id: number; name: string; shortName: string; spaceId: number | null; billingDefault: Billing; active: boolean }; spaces: Array<{ id: number; name: string }> }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  const save = (patch: Parameters<typeof updateService>[1]) =>
    start(async () => {
      const r = await updateService(service.id, patch);
      if (!r.ok) toast(r.error);
      router.refresh();
    });
  return (
    <section className="grid gap-3 rounded-card bg-surface p-4 shadow-surface sm:grid-cols-2 lg:grid-cols-5">
      <label className="grid gap-1 text-[12px] text-fg-3 lg:col-span-2">
        Nome
        <input defaultValue={service.name} onBlur={(e) => e.target.value !== service.name && save({ name: e.target.value })} className={field} />
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Nome curto
        <input defaultValue={service.shortName} onBlur={(e) => e.target.value !== service.shortName && save({ shortName: e.target.value })} className={field} />
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Espaço dos projetos
        <select value={service.spaceId ?? ''} onChange={(e) => save({ spaceId: Number(e.target.value) })} className={field}>
          {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Cobrança padrão
        <select value={service.billingDefault} onChange={(e) => save({ billingDefault: e.target.value as Billing })} className={field}>
          <option value="mensal">Por mês</option>
          <option value="contratacao">Na contratação</option>
          <option value="volume">Por volume</option>
          <option value="sessao">Por sessão</option>
        </select>
      </label>
    </section>
  );
}

export function AddGestorRoutine({ serviceId, audience }: { serviceId: number; audience: 'responsavel' | 'gestor' }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <EmptyState
      icon="pessoas"
      title={audience === 'gestor' ? 'Sem rotina do gestor' : 'Sem rotina do responsável'}
      description={audience === 'gestor' ? 'O gestor de quem executa recebe lembretes próprios: cobrar marcos, conferir a primeira entrega, perguntar como está a conta a cada tanto tempo.' : 'Monte os passos que quem executa segue com o cliente.'}
      action={
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await createRoutine(serviceId, audience);
              if (!r.ok) toast(r.error);
              router.refresh();
            })
          }
        >
          Criar rotina
        </Button>
      }
    />
  );
}
