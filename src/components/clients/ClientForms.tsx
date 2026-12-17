'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { createClient, deleteInteraction, searchAutentique, logInteraction, updateInteraction, raiseSignal, renewContract, resolveSignal, updateContract, type ClientInput, type ContractInput, type ContractItemInput } from '@/app/(app)/account-actions';
import { cx } from '@/components/cx';
import { UFS } from '@/lib/estados';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import type { Billing } from '@/db/schema';
import { money, shortDate, todayISO } from '@/lib/format';
import type { AutentiqueDoc } from '@/lib/autentique';
import { parseMoney } from '@/lib/parse-money';
import { onForm } from '@/components/form-submit';

type Option = { id: number; name: string };
export const field = 'h-10 w-full rounded-ctl bg-sunken px-3 text-[13.5px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';

export function Label({ text, children, className, hint }: { text: string; children: ReactNode; className?: string; hint?: string }) {
  return (
    <label className={cx('grid content-start gap-2', className)}>
      <span className="text-[12.5px] text-fg-3">{text}</span>
      {children}
      {hint ? <span className="text-[12px] leading-snug text-fg-4">{hint}</span> : null}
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
      <Label text="Dia de cobrança" hint="Vence nesse dia dentro de cada mês de vigência, que conta da data de início."><input name="billingDay" type="number" min={1} max={28} placeholder="ex.: 10" defaultValue={value?.billingDay ?? ''} className={field} /></Label>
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
      {/* Fora de <label>: o painel de busca tem botões próprios. */}
      <div className="grid content-start gap-2 sm:col-span-2">
        <span className="text-[12.5px] text-fg-3">Link do contrato assinado</span>
        <SignedContractField defaultValue={value?.documentUrl ?? ''} />
      </div>
      <label className="flex items-center gap-2.5 text-[13.5px] sm:col-span-2">
        <input name="autoRenew" type="checkbox" defaultChecked={value?.autoRenew} className="size-4 accent-[var(--pri)]" /> Renova sozinho no fim
      </label>
    </>
  );
}

/** Link do contrato: colado à mão ou escolhido entre os documentos do Autentique. */
function SignedContractField({ defaultValue }: { defaultValue: string }) {
  const [url, setUrl] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [docs, setDocs] = useState<AutentiqueDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const search = (q: string) =>
    start(async () => {
      const r = await searchAutentique(q);
      setError(r.ok ? null : r.error);
      setDocs(r.ok ? r.docs : null);
    });
  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <input name="documentUrl" type="url" aria-label="Link do contrato assinado" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} className={field} />
        <Button variant="secondary" size="sm" className="h-10 shrink-0" onClick={() => { setOpen(!open); if (!open && !docs) search(''); }} aria-expanded={open}>
          Buscar no Autentique
        </Button>
      </div>
      {open ? (
        <div className="grid gap-2 rounded-inner bg-sunken p-2">
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(text); } }}
            placeholder="Nome do cliente ou do documento, Enter para buscar"
            aria-label="Buscar documento no Autentique"
            className={field}
          />
          {busy ? <p className="px-1 text-[12.5px] text-fg-3">Buscando…</p> : null}
          {error ? <p role="alert" className="px-1 text-[12.5px] text-bad">{error}</p> : null}
          {docs && !busy ? (
            docs.length ? (
              <ul className="grid max-h-64 gap-1 overflow-y-auto">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => { setUrl(`${window.location.origin}/api/autentique/${d.id}`); setOpen(false); }}
                      className="grid w-full gap-0.5 rounded-inner px-3 py-2 text-left hover:bg-hover"
                    >
                      <span className="text-[13.5px]">{d.name}</span>
                      <span className="text-[12px] text-fg-3">
                        {d.signedOn ? `Assinado em ${shortDate(d.signedOn)}` : 'Falta assinatura'}
                        {d.signers.length ? ` · ${d.signers.join(', ')}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-1 text-[12.5px] text-fg-3">Nenhum documento encontrado.</p>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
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

export function NewClientButton(props: { people: Option[]; segments: Option[]; meId: number; services: ServiceOption[] }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <>
      <Button onClick={() => setOpen(true)}>Novo cliente</Button>
      {open ? (
        <ClientSheet
          {...props}
          title="Novo cliente"
          submitLabel="Criar cliente"
          onClose={() => setOpen(false)}
          onSubmit={async (input) => {
            const r = await createClient(input);
            if (r && !r.ok) toast(r.error);
          }}
        />
      ) : null}
    </>
  );
}

export type ClientInitial = { tradeName: string; cnpj: string; city: string; uf: string; contract: ContractValues; items?: Array<{ serviceId: number; amount: string; billing: Billing }> };
export type { ServiceOption };

/**
 * A folha do cadastro de cliente: a mesma no "Novo cliente" e na publicação
 * de um cliente sugerido, que chega com os campos preenchidos e uma parte a mais.
 */
export function ClientSheet({ people, segments, meId, services, initial, title, submitLabel, note, extra, onClose, onSubmit }: {
  people: Option[];
  segments: Option[];
  meId: number;
  services: ServiceOption[];
  initial?: ClientInitial;
  title: string;
  submitLabel: string;
  note?: ReactNode;
  extra?: (totals: { monthly: number; once: number }) => ReactNode;
  onClose: () => void;
  onSubmit: (input: ClientInput, form: FormData) => Promise<void>;
}) {
  const first = services[0];
  const [lines, setLines] = useState<Line[]>(
    initial?.items?.length ? initial.items.map((i, n) => ({ key: n + 1, ...i, ownerId: '' })) : first ? [{ key: 1, serviceId: first.id, amount: '', billing: first.billing, ownerId: '' }] : [],
  );
  const [pending, start] = useTransition();
  const sum = (b: Billing) => lines.filter((l) => l.billing === b).reduce((t, l) => t + (parseMoney(l.amount) || 0), 0);
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="grid gap-5 sm:grid-cols-2"
        onSubmit={onForm((form) =>
          start(() =>
            onSubmit(
              {
                tradeName: String(form.get('tradeName') ?? ''),
                cnpj: String(form.get('cnpj') ?? ''),
                city: String(form.get('city') ?? ''),
                uf: String(form.get('uf') ?? ''),
                segmentId: Number(form.get('segmentId')) || null,
                ownerId: Number(form.get('ownerId')),
                contract: readContract(form),
                items: lines.map((l): ContractItemInput => ({ serviceId: l.serviceId, amountCents: parseMoney(l.amount), billing: l.billing, ownerId: Number(l.ownerId) || null })),
              },
              form,
            ),
          )
        )}
      >
        {note ? <div className="sm:col-span-2">{note}</div> : null}
        <SectionTitle>Empresa</SectionTitle>
        <Label text="Nome do cliente" className="sm:col-span-2"><input name="tradeName" required autoFocus defaultValue={initial?.tradeName} className={field} /></Label>
        <Label text="CNPJ"><input name="cnpj" inputMode="numeric" placeholder="só números" defaultValue={initial?.cnpj} className={field} /></Label>
        <Label text="Segmento">
          <select name="segmentId" className={field} defaultValue="">
            <option value="">Sem segmento</option>
            {segments.map((sg) => <option key={sg.id} value={sg.id}>{sg.name}</option>)}
          </select>
        </Label>
        <Label text="Cidade"><input name="city" defaultValue={initial?.city} className={field} /></Label>
        <Label text="Estado"><select name="uf" defaultValue={initial?.uf?.toUpperCase() ?? ''} className={field}><option value="">Sem estado</option>{UFS.map(([uf, name]) => <option key={uf} value={uf}>{uf} · {name}</option>)}</select></Label>
        <Label text="Dono da conta" className="sm:col-span-2">
          <select name="ownerId" className={field} defaultValue={meId}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Label>
        <SectionTitle>Contrato</SectionTitle>
        <ServiceLines services={services} people={people} lines={lines} setLines={setLines} />
        <ContractFields value={initial?.contract} />
        {extra?.({ monthly: sum('mensal'), once: sum('contratacao') })}
        <p className="text-[12.5px] leading-relaxed text-fg-3 sm:col-span-2">Ao criar, cada serviço já abre o projeto e dispara a rotina de quem cuida. Os serviços mensais viram cobrança prevista no Financeiro, no dia de cobrança.</p>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : submitLabel}</Button>
        </div>
      </form>
    </Sheet>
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
        <InteractionSheet
          title="Registrar conversa"
          types={types}
          onClose={() => setOpen(null)}
          onSave={async (v) => done(await logInteraction({ accountId, ...v }), v.at > todayISO() ? 'Agendada. Aparece na agenda do cliente.' : 'Conversa registrada.')}
        />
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
            onSubmit={onForm((form) => start(async () => done(await raiseSignal({ accountId, level: form.get('level') === 'risco' ? 'risco' : 'atencao', reasonId: Number(form.get('reasonId')), note: String(form.get('note') ?? '') }), 'Sinal registrado.')))}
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

export function EditContractButton({ contractId, status, value, closeReasons }: { contractId: number; status: string; value: ContractValues; closeReasons: Option[] }) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState(status === 'rascunho' ? 'ativo' : status);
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
            onSubmit={onForm((form) =>
              start(async () => {
                const st = String(form.get('status'));
                const r = await updateContract(contractId, { ...readContract(form), status: st === 'pausado' || st === 'encerrado' ? st : 'ativo', reasonId: Number(form.get('reasonId')) || null });
                if (!r.ok) return toast(r.error);
                toast('Contrato salvo.');
                setOpen(false);
                router.refresh();
              })
            )}
          >
            <Label text="Situação" className="sm:col-span-2">
              <select name="status" value={next} onChange={(e) => setNext(e.target.value)} className={field}>
                <option value="ativo">Ativo</option>
                <option value="pausado">Pausado: não gera cobrança enquanto estiver assim</option>
                <option value="encerrado">Encerrado</option>
              </select>
            </Label>
            {next === 'encerrado' && status !== 'encerrado' ? (
              <Label text="Por que encerrou" className="sm:col-span-2">
                <select name="reasonId" required className={field} defaultValue="">
                  <option value="" disabled>Escolha o motivo</option>
                  {closeReasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </Label>
            ) : null}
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


/** Renovar sem abrir o contrato inteiro: escolhe por quanto tempo e pronto. */
export function RenewContractButton({ contractId, endOn }: { contractId: number; endOn: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Renovar</Button>
      {open ? (
        <Sheet title="Renovar contrato" onClose={() => setOpen(false)}>
          <form
            className="grid gap-5"
            onSubmit={onForm((form) =>
              start(async () => {
                const r = await renewContract(contractId, { months: Number(form.get('months')), note: String(form.get('note') ?? '') });
                if (!r.ok) return toast(r.error);
                toast('Contrato renovado.');
                setOpen(false);
                router.refresh();
              })
            )}
          >
            <p className="text-[13px] text-fg-2">Hoje termina em {endOn.split('-').reverse().join('/')}. A renovação conta a partir daí.</p>
            <Label text="Renovar por">
              <select name="months" defaultValue="12" className={field}>
                {[3, 6, 12, 24].map((m) => <option key={m} value={m}>{m} meses</option>)}
              </select>
            </Label>
            <Label text="Observação"><input name="note" placeholder="Opcional: o que foi combinado" className={field} /></Label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>{pending ? 'Renovando…' : 'Renovar'}</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

export type InteractionValue = { typeId: number; at: string; title: string; summary: string; nextStep: string; nextOn?: string };

/** Conversa registrada ou marcada (data futura vai para a agenda). Serve para criar e para corrigir. */
function InteractionSheet({ title, types, value, onClose, onSave, onDelete }: { title: string; types: Option[]; value?: InteractionValue; onClose: () => void; onSave: (v: InteractionValue) => Promise<void>; onDelete?: () => Promise<void> }) {
  const [pending, start] = useTransition();
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="grid gap-5 sm:grid-cols-2"
        onSubmit={onForm((form) =>
          start(() => onSave({ typeId: Number(form.get('typeId')), at: String(form.get('at')), title: String(form.get('title') ?? ''), summary: String(form.get('summary') ?? ''), nextStep: String(form.get('nextStep') ?? ''), nextOn: String(form.get('nextOn') ?? '') })),
        )}
      >
        <Label text="Tipo">
          <select name="typeId" defaultValue={value?.typeId} className={field}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </Label>
        <Label text="Data">
          <input name="at" type="date" defaultValue={value?.at ?? todayISO()} className={field} />
          <span className="text-[12px] text-fg-3">Data futura fica na agenda do cliente.</span>
        </Label>
        <Label text="Assunto" className="sm:col-span-2"><input name="title" required autoFocus defaultValue={value?.title} className={field} /></Label>
        <Label text="O que foi falado" className="sm:col-span-2"><textarea name="summary" rows={4} defaultValue={value?.summary} className={cx(field, 'h-auto py-2.5 leading-relaxed')} /></Label>
        <Label text="Próximo passo"><input name="nextStep" placeholder="Ex.: conferir o pagamento" defaultValue={value?.nextStep} className={field} /></Label>
        {value ? <span /> : (
          <Label text="Para quando">
            <input name="nextOn" type="date" className={field} />
            <span className="text-[12px] text-fg-3">Com data, vira uma tarefa sua.</span>
          </Label>
        )}
        <div className="flex items-center justify-end gap-2 sm:col-span-2">
          {onDelete ? (
            <button type="button" disabled={pending} onClick={() => start(onDelete)} className="mr-auto cursor-pointer text-[13px] font-medium text-bad hover:underline">Apagar</button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Corrigir ou apagar uma conversa do histórico. */
export function EditInteractionButton({ id, types, value }: { id: number; types: Option[]; value: InteractionValue }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const router = useRouter();
  const done = (r: { ok: boolean; error?: string }, msg: string) => {
    if (!r.ok) return toast(r.error ?? 'Não deu certo.');
    toast(msg);
    setOpen(false);
    router.refresh();
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer rounded-ctl px-2 py-1 text-[12.5px] font-medium text-fg-3 hover:bg-hover hover:text-fg">Editar</button>
      {open ? (
        <InteractionSheet
          title="Editar conversa"
          types={types}
          value={value}
          onClose={() => setOpen(false)}
          onSave={async (v) => done(await updateInteraction(id, v), 'Conversa salva.')}
          onDelete={async () => done(await deleteInteraction(id), 'Conversa apagada.')}
        />
      ) : null}
    </>
  );
}
