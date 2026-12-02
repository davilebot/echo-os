'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Button, Card } from '@/components/ui';

import { createTeam, deleteTeam, updatePerson, updateTeam } from './actions';

type Option = { id: number; name: string };
type Result = { ok: true } | { ok: false; error: string };
export type PersonRow = { id: number; name: string; roleId: number; role: string; departmentId: number | null; team: string | null; title: string | null; supervisorId: number | null; services: number };

const field = 'h-10 w-full rounded-ctl bg-sunken px-3 text-[13.5px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';

function useRun() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (action: () => Promise<Result>, ok?: string) =>
    start(async () => {
      const r = await action();
      if (!r.ok) toast(r.error);
      else if (ok) toast(ok);
      router.refresh();
    });
  return { run, pending };
}

/** Uma linha por pessoa. Cada campo salva sozinho ao mudar. */
export function PeopleTable({ people, teams, roles, meId }: { people: PersonRow[]; teams: Option[]; roles: Option[]; meId: number }) {
  const { run } = useRun();
  return (
    <Card padded={false}>
      <ul className="divide-y divide-line-soft">
        {people.map((p) => (
          <li key={p.id} className="grid grid-cols-2 gap-3 px-6 py-5 md:grid-cols-[minmax(0,1.1fr)_repeat(4,minmax(0,1fr))] md:items-end md:gap-4">
            <div className="col-span-2 min-w-0 self-center md:col-span-1">
              <b className="block truncate text-[14px] font-semibold">{p.name}</b>
              <span className="text-[12.5px] text-fg-3">{p.services ? `cuida de ${p.services} ${p.services === 1 ? 'serviço' : 'serviços'}` : 'nenhum serviço'}</span>
            </div>
            <label className="grid gap-1.5 text-[12px] text-fg-3">
              Papel
              <select value={p.roleId} disabled={p.id === meId} onChange={(e) => run(() => updatePerson(p.id, { roleId: Number(e.target.value) }), 'Papel trocado.')} className={field}>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-[12px] text-fg-3">
              Time
              <select value={p.departmentId ?? ''} onChange={(e) => run(() => updatePerson(p.id, { departmentId: Number(e.target.value) }), 'Time trocado.')} className={field}>
                {p.departmentId ? null : <option value="">Escolha</option>}
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-[12px] text-fg-3">
              Cargo
              <input key={`${p.id}${p.title}`} defaultValue={p.title ?? ''} placeholder="ex.: Gestor de carteira" disabled={!p.departmentId} onBlur={(e) => e.target.value.trim() !== (p.title ?? '') && run(() => updatePerson(p.id, { title: e.target.value }))} className={field} />
            </label>
            <label className="grid gap-1.5 text-[12px] text-fg-3">
              Gestor
              <select value={p.supervisorId ?? ''} disabled={!p.departmentId} onChange={(e) => run(() => updatePerson(p.id, { supervisorId: e.target.value ? Number(e.target.value) : null }), 'Gestor trocado. As tarefas abertas do gestor foram junto.')} className={field}>
                <option value="">Ninguém (topo)</option>
                {people.filter((o) => o.id !== p.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Os times: nome, quem lidera e quem está em cada um. */
export function Teams({ teams, people }: { teams: Array<Option & { leadId: number | null; members: string[] }>; people: Option[] }) {
  const { run, pending } = useRun();
  const [name, setName] = useState('');
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {teams.map((t) => (
        <div key={t.id} className="grid content-start gap-4 rounded-card bg-surface p-6 shadow-surface">
          <div className="flex items-center gap-2">
            <input key={`${t.id}${t.name}`} aria-label="Nome do time" defaultValue={t.name} onBlur={(e) => e.target.value.trim() !== t.name && run(() => updateTeam(t.id, { name: e.target.value }))} className="h-9 min-w-0 flex-1 rounded-ctl bg-transparent px-2 -mx-2 font-display text-[16px] font-semibold outline-none hover:bg-hover focus:bg-sunken" />
            {t.members.length ? null : (
              <button type="button" aria-label="Apagar time" title="Apagar time" onClick={() => run(() => deleteTeam(t.id), 'Time apagado.')} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-4 hover:bg-hover hover:text-bad">
                <Icon name="fechar" className="size-3.5" />
              </button>
            )}
          </div>
          <label className="grid gap-1.5 text-[12px] text-fg-3">
            Quem lidera
            <select value={t.leadId ?? ''} onChange={(e) => run(() => updateTeam(t.id, { leadId: e.target.value ? Number(e.target.value) : null }))} className={field}>
              <option value="">Ninguém definido</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <p className="text-[13px] text-fg-3">{t.members.length ? t.members.join(', ') : 'Ninguém neste time ainda.'}</p>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await createTeam(name);
            if (r.ok) setName('');
            return r;
          }, 'Time criado.');
        }}
        className="grid content-start gap-3 rounded-card border border-dashed border-line p-6"
      >
        <span className="text-[13px] font-medium text-fg-2">Novo time</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ex.: Customer Success" className={field} />
        <Button type="submit" variant="secondary" disabled={pending || !name.trim()}>Criar time</Button>
      </form>
    </div>
  );
}
