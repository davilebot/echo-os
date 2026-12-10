'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { addContact, createClient, logInteraction, raiseSignal, resolveSignal, updateClient, updateContract, type ContractInput, type ContractItemInput } from '@/app/(app)/account-actions';
import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import type { Billing } from '@/db/schema';
import { money, todayISO } from '@/lib/format';
import { parseMoney } from '@/lib/parse-money';

type Option = { id: number; name: string };
export const field = 'h-10 w-full rounded-ctl bg-sunken px-3 text-[13.5px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';

export function Label({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('grid content-start gap-2', className)}>
      <span className="text-[12.5px] text-fg-3">{text}</span>
      {children}
    </label>
  );
}

/** Painel que abre por cima, em vez de mandar para outra tela. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Portal: o cabeçalho tem desfoque, que prenderia o "fixed" dentro dele.
  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-end md:place-items-center" role="dialog" aria-label={title}>
      <button type="button" aria-label="Fechar" className="absolute inset-0 bg-[var(--scrim)] animate-[fade-in_200ms]" onClick={onClose} />
      <div className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-sheet bg-surface p-6 shadow-pop md:w-[560px] md:rounded-sheet md:p-8">
        <header className="mb-6 flex items-start justify-between gap-4">
          <h2 className="font-display text-[21px] font-semibold tracking-[-0.02em]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-fill-soft text-fg-2 hover:text-fg">
            <Icon name="fechar" className="size-4" />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const num = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === '' ? null : Number(v));

function readContract(form: FormData): ContractInput {
  const idx = String(form.get('adjustIndex') ?? '');
  return {
    startOn: String(form.get('startOn') ?? ''),
    endOn: String(form.get('endOn') ?? ''),
    autoRenew: form.get('autoRenew') === 'on',
    billingDay: num(form.get('billingDay')),
    loyaltyMonths: num(form.get('loyaltyMonths')),
    adjustIndex: idx === 'IPCA' || idx === 'IGPM' || idx === 'fixo' ? idx : idx === 'nenhum' ? 'nenhum' : null,
    adjustMonth: num(form.get('adjustMonth')),
    documentUrl: String(form.get('documentUrl') ?? ''),
  };
}

export type ContractValues = { startOn: string; endOn: string | null; autoRenew: boolean; billingDay: number | null; loyaltyMonths: number | null; adjustIndex: string | null; adjustMonth: number | null; documentUrl: string | null };

/** Os campos do contrato: os mesmos no cadastro e na edição. Alimentam o financeiro. */
function ContractFields({ value }: { value?: ContractValues }) {
  return (
    <>
      <Label text="Início"><input name="startOn" type="date" required defaultValue={value?.startOn ?? todayISO()} className={field} /></Label>
      <Label text="Fim"><input name="endOn" type="date" defaultValue={value?.endOn ?? ''} className={field} /></Label>
      <Label text="Dia de cobrança"><input name="billingDay" type="number" min={1} max={28} placeholder="ex.: 10" defaultValue={value?.billingDay ?? ''} className={field} /></Label>
      <Label text="Fidelidade, em meses"><input name="loyaltyMonths" type="number" min={0} max={120} placeholder="sem fidelidade" defaultValue={value?.loyaltyMonths ?? ''} className={field} /></Label>
      <Label text="Reajuste">
        <select name="adjustIndex" defaultValue={value?.adjustIndex ?? ''} className={field}>
          <option value="">Não definido</option>
          <option value="IPCA">IPCA</option>
          <option value="IGPM">IGPM</option>
          <option value="fixo">Fixo</option>
          <option value="nenhum">Sem reajuste</option>
        </select>
      </Label>
      <Label text="Mês do reajuste"><input name="adjustMonth" type="number" min={1} max={12} placeholder="1 a 12" defaultValue={value?.adjustMonth ?? ''} className={field} /></Label>
      <Label text="Link do contrato assinado" className="sm:col-span-2"><input name="documentUrl" type="url" placeholder="https://" defaultValue={value?.documentUrl ?? ''} className={field} /></Label>
      <label className="flex items-center gap-2.5 text-[13.5px] sm:col-span-2">
        <input name="autoRenew" type="checkbox" defaultChecked={value?.autoRenew} className="size-4 accent-[var(--pri)]" /> Renova sozinho no fim
      </label>
    </>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="caps pt-2 sm:col-span-2">{children}</h3>;
}

type ServiceOption = Option & { billing: Billing; routines: number };
type Line = { key: number; serviceId: number; amount: string; billing: Billing; ownerId: string };
const BILLING_OPTIONS: Array<[Billing, string]> = [['mensal', 'Por mês'], ['contratacao', 'Na contratação'], ['volume', 'Por volume'], ['sessao', 'Por sessão']];

/** As linhas do contrato: cada serviço com o valor, a forma de cobrar e quem cuida. */
function ServiceLines({ services, people, lines, setLines }: { services: ServiceOption[]; people: Option[]; lines: Line[]; setLines: (l: Line[]) => void }) {
  const set = (key: number, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const free = services.filter((sv) => !lines.some((l) => l.serviceId === sv.id));
  const add = () => free[0] && setLines([...lines, { key: Date.now(), serviceId: free[0].id, amount: '', billing: free[0].billing, ownerId: '' }]);
  const cents = (l: Line) => parseMoney(l.amount) || 0;
  const monthly = lines.filter((l) => l.billing === 'mensal').reduce((sum, l) => sum + cents(l), 0);
  const once = lines.filter((l) => l.billing === 'contratacao').reduce((sum, l) => sum + cents(l), 0);
  return (
    <div className="grid gap-3 sm:col-span-2">
      <span className="text-[12.5px] text-fg-3">Serviços e valores</span>
      {lines.map((l) => (
        <div key={l.key} className="grid gap-3 rounded-inner bg-sunken p-4 sm:grid-cols-3">
          <div className="flex items-center gap-2 sm:col-span-3">
            <select aria-label="Serviço" value={l.serviceId} onChange={(e) => { const sv = services.find((x) => x.id === Number(e.target.value)); set(l.key, { serviceId: Number(e.target.value), billing: sv?.billing ?? l.billing }); }} className={cx(field, 'bg-surface font-medium')}>
              {services.filter((sv) => sv.id === l.serviceId || free.includes(sv)).map((sv) => <option key={sv.id} value={sv.id}>{sv.name}{sv.routines ? '' : ' (sem rotina)'}</option>)}
            </select>
            <button type="button" aria-label="Tirar serviço" onClick={() => setLines(lines.filter((x) => x.key !== l.key))} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-ctl text-fg-4 hover:bg-hover hover:text-bad"><Icon name="fechar" className="size-3.5" /></button>
          </div>
          <Label text="Valor (R$)"><input aria-label="Valor" inputMode="decimal" placeholder="0,00" value={l.amount} onChange={(e) => set(l.key, { amount: e.target.value })} className={cx(field, 'bg-surface tabular-nums')} /></Label>
          <Label text="Cobrança">
            <select value={l.billing} onChange={(e) => set(l.key, { billing: e.target.value as Billing })} className={cx(field, 'bg-surface')}>
              {BILLING_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </Label>
          <Label text="Quem cuida">
            <select value={l.ownerId} onChange={(e) => set(l.key, { ownerId: e.target.value })} className={cx(field, 'bg-surface')}>
              <option value="">Dono da conta</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Label>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {free.length ? <Button variant="secondary" size="sm" onClick={add}>Adicionar serviço</Button> : <span />}
        <span className="text-[13.5px] text-fg-3">
          Total <b className="font-semibold text-fg tabular-nums">{money(monthly)}</b> por mês{once ? <>, mais <b className="font-semibold text-fg tabular-nums">{money(once)}</b> na contratação</> : null}
        </span>
      </div>
    </div>
  );
}

export function NewClientButton({ people, segments, meId, services }: { people: Option[]; segments: Option[]; meId: number; services: ServiceOption[] }) {
  const first = services[0];
  const [lines, setLines] = useState<Line[]>(first ? [{ key: 1, serviceId: first.id, amount: '', billing: first.billing, ownerId: '' }] : []);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <>
      <Button onClick={() => setOpen(true)}>Novo cliente</Button>
      {open ? (
        <Sheet title="Novo cliente" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () => {
                const r = await createClient({
                  tradeName: String(form.get('tradeName') ?? ''),
                  cnpj: String(form.get('cnpj') ?? ''),
                  city: String(form.get('city') ?? ''),
                  uf: String(form.get('uf') ?? ''),
                  segmentId: Number(form.get('segmentId')) || null,
                  ownerId: Number(form.get('ownerId')),
                  contract: readContract(form),
                  items: lines.map((l): ContractItemInput => ({ serviceId: l.serviceId, amountCents: parseMoney(l.amount), billing: l.billing, ownerId: Number(l.ownerId) || null })),
                });
                if (r && !r.ok) toast(r.error);
              })
            }
          >
            <SectionTitle>Empresa</SectionTitle>
            <Label text="Nome do cliente" className="sm:col-span-2"><input name="tradeName" required autoFocus className={field} /></Label>
            <Label text="CNPJ"><input name="cnpj" inputMode="numeric" placeholder="só números" className={field} /></Label>
            <Label text="Segmento">
              <select name="segmentId" className={field} defaultValue="">
                <option value="">Sem segmento</option>
                {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Label>
            <Label text="Cidade"><input name="city" className={field} /></Label>
            <Label text="UF"><input name="uf" maxLength={2} className={field} /></Label>
            <Label text="Dono da conta" className="sm:col-span-2">
              <select name="ownerId" className={field} defaultValue={meId}>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Label>
            <SectionTitle>Contrato</SectionTitle>
            <ServiceLines services={services} people={people} lines={lines} setLines={setLines} />
            <ContractFields />
            <p className="text-[12.5px] leading-relaxed text-fg-3 sm:col-span-2">Ao criar, cada serviço já abre o projeto e dispara a rotina de quem cuida. Os serviços mensais viram cobrança prevista no Financeiro, no dia de cobrança.</p>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Criar cliente'}</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

/** Ações do dia a dia na página do cliente: registrar conversa e mexer na saúde. */
export function ClientActions({ accountId, types, reasons, signals }: { accountId: number; types: Option[]; reasons: Option[]; signals: Array<{ id: number; level: 'atencao' | 'risco'; reason: string; note: string | null }> }) {
  const [open, setOpen] = useState<null | 'conversa' | 'saude'>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const done = (r: { ok: boolean; error?: string }, msg: string) => {
    if (!r.ok) return toast(r.error ?? 'Não deu certo.');
    toast(msg);
    setOpen(null);
    router.refresh();
  };
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen('conversa')}>Registrar conversa</Button>
      <Button variant="secondary" size="sm" onClick={() => setOpen('saude')}>Saúde{signals.length ? ` · ${signals.length}` : ''}</Button>

      {open === 'conversa' ? (
        <Sheet title="Registrar conversa" onClose={() => setOpen(null)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () =>
                done(
                  await logInteraction({ accountId, typeId: Number(form.get('typeId')), at: String(form.get('at')), title: String(form.get('title') ?? ''), summary: String(form.get('summary') ?? ''), nextStep: String(form.get('nextStep') ?? '') }),
                  'Conversa registrada.',
                ),
              )
            }
          >
            <Label text="Tipo">
              <select name="typeId" className={field}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </Label>
            <Label text="Quando"><input name="at" type="date" defaultValue={todayISO()} className={field} /></Label>
            <Label text="Assunto" className="sm:col-span-2"><input name="title" required autoFocus className={field} /></Label>
            <Label text="O que foi falado" className="sm:col-span-2"><textarea name="summary" rows={4} className={cx(field, 'h-auto py-2.5 leading-relaxed')} /></Label>
            <Label text="Próximo passo" className="sm:col-span-2"><input name="nextStep" className={field} /></Label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(null)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>Registrar</Button>
            </div>
          </form>
        </Sheet>
      ) : null}

      {open === 'saude' ? (
        <Sheet title="Saúde do cliente" onClose={() => setOpen(null)}>
          {signals.length ? (
            <ul className="mb-8 grid gap-2">
              {signals.map((s) => (
                <li key={s.id} className="flex items-start gap-3 rounded-inner bg-sunken px-4 py-3">
                  <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', s.level === 'risco' ? 'bg-bad' : 'bg-warn')} />
                  <span className="min-w-0 flex-1 text-[13.5px]">
                    <b className="font-medium">{s.level === 'risco' ? 'Risco' : 'Atenção'}: {s.reason}</b>
                    {s.note ? <span className="mt-0.5 block text-fg-3">{s.note}</span> : null}
                  </span>
                  <button type="button" disabled={pending} onClick={() => start(async () => done(await resolveSignal(s.id), 'Sinal resolvido.'))} className="shrink-0 cursor-pointer text-[12.5px] font-medium text-accent hover:underline">Resolver</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-8 text-[13.5px] text-fg-3">Nenhum sinal aberto. A saúde também muda sozinha com tarefas atrasadas, bloqueios e contrato perto do fim sem renovação.</p>
          )}
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) => start(async () => done(await raiseSignal({ accountId, level: form.get('level') === 'risco' ? 'risco' : 'atencao', reasonId: Number(form.get('reasonId')), note: String(form.get('note') ?? '') }), 'Sinal registrado.'))}
          >
            <Label text="Nível">
              <select name="level" className={field}><option value="atencao">Atenção</option><option value="risco">Risco</option></select>
            </Label>
            <Label text="Motivo">
              <select name="reasonId" className={field}>{reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            </Label>
            <Label text="Observação" className="sm:col-span-2"><input name="note" className={field} /></Label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(null)}>Fechar</Button>
              <Button type="submit" disabled={pending}>Abrir sinal</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

export function EditContractButton({ contractId, status, value }: { contractId: number; status: string; value: ContractValues }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Editar contrato</Button>
      {open ? (
        <Sheet title="Editar contrato" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () => {
                const st = String(form.get('status'));
                const r = await updateContract(contractId, { ...readContract(form), status: st === 'pausado' || st === 'encerrado' ? st : 'ativo' });
                if (!r.ok) return toast(r.error);
                toast('Contrato salvo.');
                setOpen(false);
                router.refresh();
              })
            }
          >
            <Label text="Situação" className="sm:col-span-2">
              <select name="status" defaultValue={status === 'rascunho' ? 'ativo' : status} className={field}>
                <option value="ativo">Ativo</option>
                <option value="pausado">Pausado: não gera cobrança enquanto estiver assim</option>
                <option value="encerrado">Encerrado</option>
              </select>
            </Label>
            <ContractFields value={value} />
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>Salvar contrato</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

export type ClientValues = { tradeName: string; cnpj: string | null; city: string | null; uf: string | null; segmentId: number | null; ownerId: number };

/** Corrige os dados da empresa e o dono da conta depois do cadastro. */
export function EditClientButton({ accountId, value, segments, people }: { accountId: number; value: ClientValues; segments: Option[]; people: Option[] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Editar</Button>
      {open ? (
        <Sheet title="Dados do cliente" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () => {
                const r = await updateClient(accountId, {
                  tradeName: String(form.get('tradeName') ?? ''),
                  cnpj: String(form.get('cnpj') ?? ''),
                  city: String(form.get('city') ?? ''),
                  uf: String(form.get('uf') ?? ''),
                  segmentId: Number(form.get('segmentId')) || null,
                  ownerId: Number(form.get('ownerId')),
                });
                if (!r.ok) return toast(r.error);
                toast('Dados salvos.');
                setOpen(false);
                router.refresh();
              })
            }
          >
            <Label text="Nome do cliente" className="sm:col-span-2"><input name="tradeName" required autoFocus defaultValue={value.tradeName} className={field} /></Label>
            <Label text="CNPJ"><input name="cnpj" inputMode="numeric" placeholder="só números" defaultValue={value.cnpj ?? ''} className={cx(field, 'tabular-nums')} /></Label>
            <Label text="Segmento">
              <select name="segmentId" className={field} defaultValue={value.segmentId ?? ''}>
                <option value="">Sem segmento</option>
                {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Label>
            <Label text="Cidade"><input name="city" defaultValue={value.city ?? ''} className={field} /></Label>
            <Label text="UF"><input name="uf" maxLength={2} defaultValue={value.uf ?? ''} className={cx(field, 'uppercase')} /></Label>
            <Label text="Dono da conta" className="sm:col-span-2">
              <select name="ownerId" className={field} defaultValue={value.ownerId}>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>Salvar</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

const CONTACT_ROLES: Array<[string, string]> = [['decisor', 'Decide'], ['operacional', 'Opera'], ['financeiro', 'Financeiro'], ['aprovador_icp', 'Aprova o ICP']];

/** Pessoa do lado do cliente, com o papel dela na conta. */
export function AddContactButton({ accountId }: { accountId: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer text-[12.5px] text-fg-3 hover:text-fg">Adicionar</button>
      {open ? (
        <Sheet title="Pessoa do cliente" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () => {
                const r = await addContact(accountId, {
                  name: String(form.get('name') ?? ''),
                  title: String(form.get('title') ?? ''),
                  email: String(form.get('email') ?? ''),
                  phone: String(form.get('phone') ?? ''),
                  roles: form.getAll('roles').map(String),
                });
                if (!r.ok) return toast(r.error);
                toast('Pessoa adicionada.');
                setOpen(false);
                router.refresh();
              })
            }
          >
            <Label text="Nome"><input name="name" required autoFocus className={field} /></Label>
            <Label text="Cargo"><input name="title" placeholder="Gerente comercial" className={field} /></Label>
            <Label text="E-mail"><input name="email" type="email" className={field} /></Label>
            <Label text="Telefone"><input name="phone" inputMode="tel" className={cx(field, 'tabular-nums')} /></Label>
            <fieldset className="grid gap-2 sm:col-span-2">
              <legend className="mb-2 text-[12.5px] text-fg-3">Papel na conta</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {CONTACT_ROLES.map(([v, t]) => (
                  <label key={v} className="flex items-center gap-2 text-[13.5px]">
                    <input type="checkbox" name="roles" value={v} className="size-4 accent-[var(--pri)]" /> {t}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>Adicionar</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}
