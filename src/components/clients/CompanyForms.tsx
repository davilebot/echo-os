'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { removeContact, saveContact, setCompanyValue, updateCompany } from '@/app/(app)/company-actions';
import { Label, Sheet, field } from '@/components/clients/ClientForms';
import { cx } from '@/components/cx';
import { UFS } from '@/lib/estados';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import type { ContactRole } from '@/db/schema';
import type { CustomList, ListOption } from '@/lib/list-options';

type Result = { ok: boolean; error?: string };

function useSave(onDone: () => void) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const run = (action: () => Promise<Result>, message: string) =>
    start(async () => {
      const r = await action();
      if (!r.ok) return toast(r.error ?? 'Não deu certo.');
      toast(message);
      onDone();
      router.refresh();
    });
  return { pending, run };
}

const pick = (form: FormData, name: string) => Number(form.get(name)) || null;

/** Escolha de uma lista. O link leva direto à lista em Ajustes, para quem pode editar. */
function ListSelect({ name, label, options, value, empty, listKey, canConfigure, className }: { name: string; label: string; options: ListOption[]; value: number | null | undefined; empty: string; listKey: string; canConfigure: boolean; className?: string }) {
  return (
    <Label text={label} className={className}>
      <select name={name} defaultValue={value ?? ''} className={field}>
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
            {o.active ? '' : ' (inativo)'}
          </option>
        ))}
      </select>
      {canConfigure && !options.length ? (
        <Link href={`/ajustes#lista=${listKey}`} className="text-[12px] text-accent hover:underline">
          Lista vazia. Cadastre os valores em Ajustes
        </Link>
      ) : null}
    </Label>
  );
}

const customOf = (form: FormData, lists: CustomList[]) => Object.fromEntries(lists.map((l) => [l.key, pick(form, `custom.${l.key}`)]));

export type CompanyValues = {
  tradeName: string;
  legalName: string | null;
  cnpj: string | null;
  city: string | null;
  uf: string | null;
  site: string | null;
  linkedin: string | null;
  segmentId: number | null;
  sizeId: number | null;
  originId: number | null;
  ownerId: number;
};

export function EditCompanyButton({ accountId, value, people, options, custom, chosen, canConfigure }: { accountId: number; value: CompanyValues; people: Array<{ id: number; name: string }>; options: Record<'segmento' | 'porte' | 'origem_conta', ListOption[]>; custom: CustomList[]; chosen: Record<string, number>; canConfigure: boolean }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useSave(() => setOpen(false));
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Editar dados</Button>
      {open ? (
        <Sheet title="Dados da empresa" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
              run(
                () =>
                  updateCompany(accountId, {
                    tradeName: String(form.get('tradeName') ?? ''),
                    legalName: String(form.get('legalName') ?? ''),
                    cnpj: String(form.get('cnpj') ?? ''),
                    city: String(form.get('city') ?? ''),
                    uf: String(form.get('uf') ?? ''),
                    site: String(form.get('site') ?? ''),
                    linkedin: String(form.get('linkedin') ?? ''),
                    segmentId: pick(form, 'segmentId'),
                    sizeId: pick(form, 'sizeId'),
                    originId: pick(form, 'originId'),
                    ownerId: pick(form, 'ownerId'),
                    custom: customOf(form, custom),
                  }),
                'Dados da empresa salvos.',
              );
            }}
          >
            <Label text="Nome do cliente" className="sm:col-span-2"><input name="tradeName" required defaultValue={value.tradeName} className={field} /></Label>
            <Label text="Razão social"><input name="legalName" defaultValue={value.legalName ?? ''} className={field} /></Label>
            <Label text="CNPJ"><input name="cnpj" inputMode="numeric" defaultValue={value.cnpj ?? ''} className={cx(field, 'tabular-nums')} /></Label>
            <ListSelect name="segmentId" label="Segmento" options={options.segmento} value={value.segmentId} empty="Sem segmento" listKey="segmento" canConfigure={canConfigure} />
            <ListSelect name="sizeId" label="Porte" options={options.porte} value={value.sizeId} empty="Sem porte" listKey="porte" canConfigure={canConfigure} />
            <Label text="Cidade"><input name="city" defaultValue={value.city ?? ''} className={field} /></Label>
            <Label text="Estado"><select name="uf" defaultValue={value.uf ?? ''} className={field}><option value="">Sem estado</option>{UFS.map(([uf, name]) => <option key={uf} value={uf}>{uf} · {name}</option>)}</select></Label>
            <ListSelect name="originId" label="Como chegou" options={options.origem_conta} value={value.originId} empty="Sem origem" listKey="origem_conta" canConfigure={canConfigure} />
            {people.length ? (
              <Label text="Dono da conta">
                <select name="ownerId" defaultValue={value.ownerId} className={field}>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Label>
            ) : null}
            <Label text="Site"><input name="site" inputMode="url" placeholder="empresa.com.br" defaultValue={value.site ?? ''} className={field} /></Label>
            <Label text="LinkedIn da empresa" className="sm:col-span-2"><input name="linkedin" inputMode="url" placeholder="linkedin.com/company/" defaultValue={value.linkedin ?? ''} className={field} /></Label>
            {custom.map((l) => (
              <ListSelect key={l.key} name={`custom.${l.key}`} label={l.name} options={l.options} value={chosen[l.key]} empty="Sem valor" listKey={l.key} canConfigure={canConfigure} />
            ))}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

export type ContactValues = { id: number; name: string; title: string | null; email: string | null; phone: string | null; linkedin: string | null; roles: ContactRole[]; primary: boolean };

const ROLE_OPTIONS: Array<[ContactRole, string]> = [['decisor', 'Decisor'], ['operacional', 'Operacional'], ['financeiro', 'Financeiro'], ['aprovador_icp', 'Aprova o ICP']];

/** Cria (sem `value`) ou edita uma pessoa do cliente. */
export function ContactSheet({ accountId, value, cargos, custom, chosen, canConfigure, onClose }: { accountId: number; value?: ContactValues; cargos: ListOption[]; custom: CustomList[]; chosen?: Record<string, number>; canConfigure: boolean; onClose: () => void }) {
  const { pending, run } = useSave(onClose);
  const [confirming, setConfirming] = useState(false);
  return (
    <Sheet title={value ? value.name : 'Nova pessoa'} onClose={onClose}>
      <form
        className="grid gap-5 sm:grid-cols-2"
        onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
              run(
            () =>
              saveContact(accountId, {
                id: value?.id ?? null,
                name: String(form.get('name') ?? ''),
                title: String(form.get('title') ?? ''),
                email: String(form.get('email') ?? ''),
                phone: String(form.get('phone') ?? ''),
                linkedin: String(form.get('linkedin') ?? ''),
                roles: form.getAll('roles').map(String) as ContactRole[],
                primary: form.get('primary') === 'on',
                custom: customOf(form, custom),
              }),
            value ? 'Contato salvo.' : 'Pessoa adicionada.',
          );
            }}
      >
        <Label text="Nome" className="sm:col-span-2"><input name="name" required autoFocus defaultValue={value?.name ?? ''} className={field} /></Label>
        <Label text="Cargo">
          <input name="title" list="cargos-da-lista" autoComplete="off" defaultValue={value?.title ?? ''} placeholder="Comece a digitar" className={field} />
          <datalist id="cargos-da-lista">{cargos.filter((c) => c.active).map((c) => <option key={c.id} value={c.name.split(' › ').at(-1)} />)}</datalist>
        </Label>
        <Label text="Papel na conta">
          <span className="flex flex-wrap gap-1.5">
            {ROLE_OPTIONS.map(([key, label]) => (
              <label key={key} className="flex h-8 cursor-pointer items-center rounded-full bg-sunken px-3 text-[12.5px] ring-1 ring-line ring-inset transition-colors has-[:checked]:bg-accent-soft has-[:checked]:text-accent has-[:checked]:ring-transparent has-[:focus-visible]:ring-accent-mark">
                <input type="checkbox" name="roles" value={key} defaultChecked={value?.roles.includes(key)} className="sr-only" />
                {label}
              </label>
            ))}
          </span>
        </Label>
        <Label text="E-mail"><input name="email" type="email" defaultValue={value?.email ?? ''} className={field} /></Label>
        <Label text="Telefone"><input name="phone" type="tel" defaultValue={value?.phone ?? ''} className={field} /></Label>
        <Label text="LinkedIn" className="sm:col-span-2"><input name="linkedin" inputMode="url" placeholder="linkedin.com/in/" defaultValue={value?.linkedin ?? ''} className={field} /></Label>
        {custom.map((l) => (
          <ListSelect key={l.key} name={`custom.${l.key}`} label={l.name} options={l.options} value={chosen?.[l.key]} empty="Sem valor" listKey={l.key} canConfigure={canConfigure} />
        ))}
        <label className="flex items-center gap-2 text-[13px] sm:col-span-2">
          <input type="checkbox" name="primary" defaultChecked={value?.primary ?? false} className="size-4 accent-[var(--accent)]" />
          Contato principal do cliente
        </label>
        <div className="flex items-center gap-2 sm:col-span-2">
          {value ? (
            confirming ? (
              <Button variant="ghost" className="text-bad" disabled={pending} onClick={() => run(() => removeContact(accountId, value.id), 'Pessoa removida do cliente.')}>
                Confirmar remoção
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirming(true)}>Remover do cliente</Button>
            )
          ) : null}
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Lista de pessoas do cliente, com adicionar e editar. */
export function ContactsCard({ accountId, contacts, cargos, custom, chosen, canConfigure, roleLabel }: { accountId: number; contacts: Array<ContactValues & { cargo: string | null }>; cargos: ListOption[]; custom: CustomList[]; chosen: Record<number, Record<string, number>>; canConfigure: boolean; roleLabel: Record<string, string> }) {
  const [open, setOpen] = useState<number | 'novo' | null>(null);
  const editing = typeof open === 'number' ? contacts.find((c) => c.id === open) : undefined;
  return (
    <>
      <ul className="p-1.5">
        {contacts.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => setOpen(c.id)} className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-inner px-3 py-1.5 text-left hover:bg-hover">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#d8e3f0] text-[10.5px] font-semibold text-[#27415f]">{c.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{c.name}{c.primary ? <span className="ml-1.5 text-[11.5px] font-normal text-fg-4">principal</span> : null}</span>
                <span className="block truncate text-[12px] text-fg-3">{[c.cargo ?? c.title, c.roles.map((r) => roleLabel[r]).join(', ')].filter(Boolean).join(' · ') || 'Sem cargo'}</span>
                {c.email || c.phone ? <span className="block truncate text-[12px] text-fg-4">{[c.email, c.phone].filter(Boolean).join(' · ')}</span> : null}
              </span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => setOpen('novo')} className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-inner px-3 text-[13px] font-medium text-accent hover:bg-hover">
            <span className="grid size-7 place-items-center"><Icon name="mais" className="size-4" /></span>
            Adicionar pessoa
          </button>
        </li>
      </ul>
      {open !== null ? <ContactSheet key={String(open)} accountId={accountId} value={editing} cargos={cargos} custom={custom} chosen={editing ? chosen[editing.id] : undefined} canConfigure={canConfigure} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Valor de lista na ficha: parece texto, abre a lista no clique e salva na escolha. */
export function InlineListValue({ accountId, list, name, options, value, empty }: { accountId: number; list: string; name: string; options: ListOption[]; value: number | null | undefined; empty: string }) {
  const [pending, start] = useTransition();
  const [current, setCurrent] = useState(value ?? null);
  const toast = useToast();
  const router = useRouter();
  const label = options.find((o) => o.id === current)?.name;
  return (
    <span className={cx('group relative -mx-1.5 inline-flex max-w-full items-center gap-1 rounded-[7px] px-1.5 hover:bg-hover', pending && 'opacity-60')}>
      <span className={cx('truncate', !label && 'text-fg-4')}>{label ?? empty}</span>
      <Icon name="chevron" className="size-3 shrink-0 rotate-90 text-fg-4 opacity-0 transition-opacity group-hover:opacity-100" />
      <select
        aria-label={`Trocar ${name}`}
        value={current ?? ''}
        disabled={pending}
        onChange={(e) => {
          const next = Number(e.target.value) || null;
          const before = current;
          setCurrent(next);
          start(async () => {
            const r = await setCompanyValue(accountId, list, next);
            if (!r.ok) {
              setCurrent(before);
              return toast(r.error);
            }
            router.refresh();
          });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
            {o.active ? '' : ' (inativo)'}
          </option>
        ))}
      </select>
    </span>
  );
}
