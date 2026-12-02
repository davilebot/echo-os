'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { addService, setServiceOwner } from '@/app/(app)/service-actions';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import type { Billing } from '@/db/schema';
import { todayISO } from '@/lib/format';

const field = 'h-9 w-full rounded-ctl bg-sunken px-3 text-[13px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';
type Option = { id: number; name: string };

/** Quem cuida deste serviço nesta conta. Trocar passa as tarefas abertas junto. */
export function OwnerSelect({ projectId, ownerId, people }: { projectId: number; ownerId: number | null; people: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  return (
    <select
      aria-label="Responsável pelo serviço"
      value={ownerId ?? ''}
      onChange={(e) =>
        start(async () => {
          const r = await setServiceOwner(projectId, Number(e.target.value));
          toast(r.ok ? 'Responsável trocado. As tarefas abertas foram junto.' : r.error);
          router.refresh();
        })
      }
      className="h-8 cursor-pointer rounded-ctl bg-transparent px-2 text-[13px] font-medium hover:bg-hover"
    >
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

/** Adicionar um serviço ao contrato: é o gatilho que cria o projeto e dispara as rotinas. */
export function AddService({ accountId, ownerId, services, people }: { accountId: number; ownerId: number; services: Array<Option & { billing: Billing; routines: number }>; people: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Adicionar serviço ao contrato</Button>;
  return (
    <form
      className="grid gap-3 rounded-card bg-surface p-4 shadow-surface sm:grid-cols-2 lg:grid-cols-5"
      action={(form) =>
        start(async () => {
          const serviceId = Number(form.get('serviceId'));
          const r = await addService({ accountId, serviceId, ownerId: Number(form.get('ownerId')) || null, amountCents: parseMoney(String(form.get('amount') ?? '')), billing: services.find((s) => s.id === serviceId)?.billing ?? 'mensal', startOn: String(form.get('startOn')) });
          if (!r.ok) toast(r.error);
          else {
            toast(`Serviço adicionado. A rotina criou ${r.created} ${r.created === 1 ? 'tarefa' : 'tarefas'}.`);
            setOpen(false);
          }
          router.refresh();
        })
      }
    >
      <label className="grid gap-1 text-[12px] text-fg-3 lg:col-span-2">
        Serviço
        <select name="serviceId" required className={field}>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.routines ? '' : ' (sem rotina)'}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Quem cuida
        <select name="ownerId" defaultValue={ownerId} className={field}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Valor (R$)
        <input name="amount" inputMode="decimal" placeholder="0" className={field} />
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Começa em
        <input name="startOn" type="date" defaultValue={todayISO()} required className={field} />
      </label>
      <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-5">
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
        <Button type="submit" disabled={pending}>{pending ? 'Disparando a rotina…' : 'Adicionar e disparar a rotina'}</Button>
      </div>
    </form>
  );
}

/** Valor em reais no jeito brasileiro ("1.500,50", "1500", "1500.5") para centavos. NaN se não for número. */
function parseMoney(raw: string): number {
  const text = raw.replace(/[R$\s]/g, '');
  if (!text) return 0;
  const normal = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, '') : text;
  const value = Number(normal);
  return Number.isFinite(value) ? Math.round(value * 100) : Number.NaN;
}
