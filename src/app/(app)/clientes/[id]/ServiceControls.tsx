'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { addService, setItemVolume, setServiceOwner, updateContractItem } from '@/app/(app)/service-actions';
import { Label, Sheet, field as sheetField } from '@/components/clients/ClientForms';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import type { Billing } from '@/db/schema';
import { addDays, todayISO } from '@/lib/format';
import { parseMoney } from '@/lib/parse-money';
import { onForm } from '@/components/form-submit';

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
      onSubmit={onForm((form) =>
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
      )}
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

/** Volume por ciclo do serviço contratado. Salva ao sair do campo. */
export function VolumeInput({ itemId, volume, unit }: { itemId: number; volume: number | null; unit: string }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  return (
    <label className="flex items-center gap-1.5 text-[12.5px] text-fg-3">
      <input
        type="number"
        min={1}
        aria-label={`Volume por ciclo, em ${unit}`}
        defaultValue={volume ?? ''}
        placeholder="sem meta"
        onBlur={(e) => {
          const next = e.target.value ? Number(e.target.value) : null;
          if (next === volume) return;
          start(async () => {
            const r = await setItemVolume(itemId, next);
            toast(r.ok ? 'Volume do ciclo salvo.' : r.error);
            router.refresh();
          });
        }}
        className="h-8 w-24 rounded-ctl bg-surface px-2 text-right text-[13px] tabular-nums outline-none ring-1 ring-line ring-inset focus:ring-accent-mark"
      />
      {unit} por ciclo
    </label>
  );
}

/** Mudar valor ou encerrar um serviço do contrato, sem mexer no resto. */
export function EditItemButton({ itemId, service, amountCents, startOn, endOn }: { itemId: number; service: string; amountCents: number; startOn: string; endOn: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer rounded-ctl px-2 py-1 text-[12.5px] font-medium text-fg-3 hover:bg-hover hover:text-fg">
        Editar
      </button>
      {open ? (
        <Sheet title={service} onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            onSubmit={onForm((form) =>
              start(async () => {
                const r = await updateContractItem(itemId, { amountCents: parseMoney(String(form.get('amount') ?? '')), effectiveOn: String(form.get('effectiveOn') ?? ''), endOn: String(form.get('endOn') ?? ''), note: String(form.get('note') ?? '') });
                if (!r.ok) return toast(r.error);
                toast('Serviço atualizado.');
                setOpen(false);
                router.refresh();
              })
            )}
          >
            <Label text="Valor (R$)"><input name="amount" inputMode="decimal" required defaultValue={(amountCents / 100).toFixed(2).replace('.', ',')} className={sheetField} /></Label>
            <Label text="Valor novo vale a partir de"><input name="effectiveOn" type="date" required defaultValue={todayISO()} className={sheetField} /></Label>
            <Label text="Fim do serviço" className="sm:col-span-2">
              <input name="endOn" type="date" defaultValue={endOn ?? ''} className={sheetField} />
              <span className="text-[12px] text-fg-3">Vazio enquanto o serviço continua. Com data, as cobranças depois dela e as tarefas abertas da rotina são canceladas.</span>
            </Label>
            <Label text="Motivo" className="sm:col-span-2"><input name="note" placeholder="Opcional: reajuste, desconto, cliente pediu para parar" className={sheetField} /></Label>
            <div className="flex items-center justify-end gap-2 sm:col-span-2">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    // Entrou por engano: fim um dia antes do início tira o serviço do contrato.
                    const r = await updateContractItem(itemId, { amountCents, effectiveOn: todayISO(), endOn: addDays(startOn, -1), note: 'Tirado do contrato' });
                    if (!r.ok) return toast(r.error);
                    toast('Serviço tirado do contrato.');
                    setOpen(false);
                    router.refresh();
                  })
                }
                className="mr-auto cursor-pointer text-[13px] font-medium text-bad hover:underline"
              >
                Tirar do contrato
              </button>
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}
