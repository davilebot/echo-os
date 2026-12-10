'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Button, Card } from '@/components/ui';

import { REACH_LABEL, type Reach } from '@/lib/reach';

import { accessLink, createPerson, createTeam, deleteTeam, setActive, setReach, updateIdentity, updatePerson, updateTeam } from './actions';

type Option = { id: number; name: string };
type Result = { ok: true } | { ok: false; error: string };
export type PersonRow = { id: number; name: string; email: string; active: boolean; pending: boolean; lastLoginAt: string | null; roleId: number; role: string; departmentId: number | null; team: string | null; title: string | null; supervisorId: number | null; services: number };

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

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-end md:place-items-center" role="dialog" aria-label={title}>
      <button type="button" aria-label="Fechar" className="absolute inset-0 bg-[var(--scrim)] animate-[fade-in_200ms]" onClick={onClose} />
      <div className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-sheet bg-surface p-6 shadow-pop md:w-[520px] md:rounded-sheet md:p-8">
        <h2 className="mb-6 font-display text-[21px] font-semibold tracking-[-0.02em]">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Mostra o link de acesso para copiar e mandar à pessoa. */
function LinkSheet({ name, link, onClose }: { name: string; link: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Sheet title={`Link de acesso de ${name.split(' ')[0]}`} onClose={onClose}>
      <p className="text-[13.5px] leading-relaxed text-fg-2">Mande este link para a pessoa. Com ele ela cria a própria senha e já entra. Vale por 7 dias e uma vez só; gerar outro cancela este.</p>
      <div className="mt-5 flex gap-2">
        <input readOnly value={link} onFocus={(e) => e.target.select()} className={cx(field, 'font-mono text-[12px]')} />
        <Button onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? 'Copiado' : 'Copiar'}</Button>
      </div>
      <div className="mt-6 flex justify-end"><Button variant="ghost" onClick={onClose}>Fechar</Button></div>
    </Sheet>
  );
}

/** Cadastro de pessoa: sem senha, sai com o link de primeiro acesso. */
export function NewPersonButton({ teams, roles, people }: { teams: Option[]; roles: Option[]; people: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button onClick={() => setOpen(true)}>Nova pessoa</Button>
      {open ? (
        <Sheet title="Nova pessoa" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () => {
                const name = String(form.get('name') ?? '');
                const r = await createPerson({ name, email: String(form.get('email') ?? ''), roleId: Number(form.get('roleId')), departmentId: Number(form.get('departmentId')), title: String(form.get('title') ?? ''), supervisorId: Number(form.get('supervisorId')) || null });
                if (!r.ok) return toast(r.error);
                setOpen(false);
                setLink({ name, url: r.link! });
                router.refresh();
              })
            }
          >
            <label className="grid gap-2 text-[12.5px] text-fg-3 sm:col-span-2">Nome<input name="name" required autoFocus className={field} /></label>
            <label className="grid gap-2 text-[12.5px] text-fg-3 sm:col-span-2">Email (é o login)<input name="email" type="email" required className={field} /></label>
            <label className="grid gap-2 text-[12.5px] text-fg-3">Papel
              <select name="roleId" defaultValue={roles.find((r) => r.name.startsWith('Gestor'))?.id} className={field}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            </label>
            <label className="grid gap-2 text-[12.5px] text-fg-3">Time
              <select name="departmentId" className={field}>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </label>
            <label className="grid gap-2 text-[12.5px] text-fg-3">Cargo<input name="title" placeholder="ex.: Gestor de carteira" className={field} /></label>
            <label className="grid gap-2 text-[12.5px] text-fg-3">Gestor
              <select name="supervisorId" className={field}><option value="">Ninguém (topo)</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>{pending ? 'Criando…' : 'Criar e gerar link'}</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
      {link ? <LinkSheet name={link.name} link={link.url} onClose={() => setLink(null)} /> : null}
    </>
  );
}

const DATE = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone: 'America/Sao_Paulo' });

/** Ações de acesso de uma pessoa: dados, link e desativar. */
function AccessActions({ p, meId }: { p: PersonRow; meId: number }) {
  const router = useRouter();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ ok: boolean; error?: string; link?: string }>, ok?: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return toast(r.error ?? 'Não deu certo.');
      if (r.link) setLink(r.link);
      else if (ok) toast(ok);
      router.refresh();
    });
  return (
    <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] md:col-span-5">
      <span className="text-fg-3">{p.email}</span>
      {p.pending ? <span className="rounded-full bg-warn-soft px-2.5 py-0.5 font-medium text-warn">Convite pendente</span> : <span className="text-fg-4">{p.lastLoginAt ? `último acesso ${DATE.format(new Date(p.lastLoginAt))}` : 'nunca entrou'}</span>}
      <span className="ml-auto flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>Nome e email</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => accessLink(p.id))}>{p.pending ? 'Novo convite' : 'Link de nova senha'}</Button>
        {p.id !== meId ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => setActive(p.id, false), `${p.name} não entra mais. As contas e tarefas continuam com essa pessoa até você trocar.`)} className="text-bad">Desativar</Button> : null}
      </span>
      {link ? <LinkSheet name={p.name} link={link} onClose={() => setLink(null)} /> : null}
      {edit ? (
        <Sheet title="Nome e email" onClose={() => setEdit(false)}>
          <form
            className="grid gap-5"
            action={(form) =>
              act(async () => {
                const r = await updateIdentity(p.id, { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? '') });
                if (r.ok) setEdit(false);
                return r;
              }, 'Dados salvos.')
            }
          >
            <label className="grid gap-2 text-[12.5px] text-fg-3">Nome<input name="name" defaultValue={p.name} required className={field} /></label>
            <label className="grid gap-2 text-[12.5px] text-fg-3">Email (é o login)<input name="email" type="email" defaultValue={p.email} required className={field} /></label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEdit(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>Salvar</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </div>
  );
}

/** Quem foi desativado: não entra, mas o histórico continua com o nome. */
export function InactivePeople({ people }: { people: PersonRow[] }) {
  const { run, pending } = useRun();
  return (
    <details className="rounded-card bg-surface shadow-surface">
      <summary className="cursor-pointer px-6 py-4 text-[13.5px] font-medium text-fg-2">Desativados · {people.length}</summary>
      <ul className="divide-y divide-line-soft border-t border-line-soft">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 px-6 py-3.5 text-[13.5px]">
            <b className="font-medium">{p.name}</b>
            <span className="text-fg-3">{p.email}</span>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => setActive(p.id, true), 'Reativada. Gere um link de nova senha se ela não lembrar.')} className="ml-auto">Reativar</Button>
          </li>
        ))}
      </ul>
    </details>
  );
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
            <AccessActions p={p} meId={meId} />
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

/** Alcance de um papel, editável na tabela de acessos. */
export function ReachSelect({ roleId, value, label, action = 'ver' }: { roleId: number; value: Reach; label: string; action?: 'ver' | 'editar' }) {
  const { run } = useRun();
  return (
    <select aria-label={`${action === 'ver' ? 'Alcance' : 'Edição'} de ${label}`} value={value} onChange={(e) => run(() => setReach(roleId, e.target.value as Reach, action), 'Acesso atualizado. Vale no próximo clique.')} className={cx(field, 'h-9 max-w-[220px]')}>
      {Object.entries(REACH_LABEL).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  );
}
