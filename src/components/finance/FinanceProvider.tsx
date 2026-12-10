'use client';

import { useRouter } from 'next/navigation';
import { createContext, useActionState, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from 'react';

import {
  cancelEntry,
  entrySettlements,
  restoreEntry,
  reverseSettlement,
  saveEntry,
  settleEntry,
  type Result,
} from '@/app/(app)/financeiro/actions';
import { Badge, Button, Field, Input, SegmentedControl, Select, Textarea, cx } from '@/components/ui';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { money, shortDate, todayISO } from '@/lib/format';
import type { EntryRow, FormOptions } from '@/lib/finance';
import { STATUS_TONE, STATUS_TEXT } from './tones';
import { onForm } from '@/components/form-submit';

type Ctx = { open: (entry?: EntryRow, kind?: 'receita' | 'despesa') => void; options: FormOptions };
const FinanceContext = createContext<Ctx | null>(null);

export function useFinance(): Ctx {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance fora do FinanceProvider');
  return ctx;
}

/** Guarda as opções dos formulários e a folha de lançamento, aberta de qualquer tela do financeiro. */
export function FinanceProvider({ options, children }: { options: FormOptions; children: ReactNode }) {
  const [state, setState] = useState<{ entry?: EntryRow; kind: 'receita' | 'despesa'; key: number } | null>(null);
  const ctx = useMemo<Ctx>(() => ({ options, open: (entry, kind = 'despesa') => setState({ entry, kind: entry?.kind ?? kind, key: Date.now() }) }), [options]);

  // Atalho N: novo lançamento, como no resto do sistema (fora de campos de texto).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input,textarea,select,[contenteditable=true],dialog')) return;
      e.preventDefault();
      ctx.open(undefined, 'despesa');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctx]);

  return (
    <FinanceContext.Provider value={ctx}>
      {children}
      {state ? <EntrySheet key={state.key} entry={state.entry} initialKind={state.kind} onClose={() => setState(null)} /> : null}
    </FinanceContext.Provider>
  );
}

/** Botão principal da área: a cápsula da tela. */
export function NewEntryButton({ kind = 'despesa', label = 'Novo lançamento', capsule = true }: { kind?: 'receita' | 'despesa'; label?: string; capsule?: boolean }) {
  const { open } = useFinance();
  return (
    <Button capsule={capsule} variant={capsule ? 'primary' : 'secondary'} size={capsule ? 'md' : 'sm'} shortcut={capsule ? 'N' : undefined} onClick={() => open(undefined, kind)}>
      {label}
    </Button>
  );
}

/** Linha clicável que abre o lançamento na folha. */
export function EntryOpener({ entry, className, children }: { entry: EntryRow; className?: string; children: ReactNode }) {
  const { open } = useFinance();
  return (
    <button type="button" onClick={() => open(entry)} className={cx('w-full cursor-pointer text-left', className)}>
      {children}
    </button>
  );
}

const centsToInput = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function CategorySelect({ kind, value, name = 'categoryId' }: { kind: 'receita' | 'despesa'; value?: number; name?: string }) {
  const { options } = useFinance();
  const cats = options.categories.filter((c) => c.kind === kind && (c.active || c.id === value));
  const groups = cats.filter((c) => !c.parentId);
  return (
    <Select id={name} name={name} defaultValue={value ?? ''} required>
      <option value="" disabled>
        Escolha
      </option>
      {groups.map((g) => {
        const kids = cats.filter((c) => c.parentId === g.id);
        return kids.length ? (
          <optgroup key={g.id} label={g.label}>
            {kids.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </optgroup>
        ) : (
          <option key={g.id} value={g.id}>
            {g.label}
          </option>
        );
      })}
    </Select>
  );
}

export function SupplierField({ value }: { value?: number | null }) {
  const { options } = useFinance();
  const [typing, setTyping] = useState(false);
  return (
    <Field label="Fornecedor" htmlFor={typing ? 'newSupplier' : 'supplierId'}>
      {typing ? (
        <div className="flex gap-2">
          <Input id="newSupplier" name="newSupplier" placeholder="Nome do fornecedor" autoFocus />
          <Button variant="ghost" size="sm" className="h-9.5" onClick={() => setTyping(false)}>
            Escolher
          </Button>
        </div>
      ) : (
        <Select
          id="supplierId"
          name="supplierId"
          defaultValue={value ?? ''}
          onChange={(e) => {
            if (e.target.value === 'novo') setTyping(true);
          }}
        >
          <option value="">Nenhum</option>
          {options.suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
          <option value="novo">Cadastrar novo…</option>
        </Select>
      )}
    </Field>
  );
}

export function FinAccountSelect({ value, name = 'finAccountId', id }: { value?: number | null; name?: string; id?: string }) {
  const { options } = useFinance();
  return (
    <Select id={id ?? name} name={name} defaultValue={value ?? ''}>
      <option value="">Nenhuma</option>
      {options.finAccounts
        .filter((a) => a.active || a.id === value)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
    </Select>
  );
}

/**
 * A folha do lançamento. Novo: o essencial primeiro (tipo, descrição, valor,
 * vencimento, categoria), o resto em "Mais detalhes". Existente: os mesmos
 * campos, as baixas e as ações de pagar, estornar e cancelar.
 */
function EntrySheet({ entry, initialKind, onClose }: { entry?: EntryRow; initialKind: 'receita' | 'despesa'; onClose: () => void }) {
  const { options } = useFinance();
  const router = useRouter();
  const toast = useToast();
  const [kind, setKind] = useState<'receita' | 'despesa'>(initialKind);
  const [more, setMore] = useState(Boolean(entry && (entry.costCenterId || entry.note || entry.accountId || entry.supplierId)));
  const [paidNow, setPaidNow] = useState(false);
  const [state, action, pending] = useActionState<Result | null, FormData>(saveEntry, null);
  const today = todayISO();

  useEffect(() => {
    if (state?.ok) {
      toast(entry ? 'Lançamento salvo' : kind === 'receita' ? 'Receita lançada' : 'Despesa lançada');
      router.refresh();
      onClose();
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const locked = entry?.status === 'cancelado';
  const title = entry ? entry.title : kind === 'receita' ? 'Nova receita' : 'Nova despesa';

  return (
    <Sheet open onClose={onClose} title={title} description={entry ? `${entry.kind === 'receita' ? 'Receita' : 'Despesa'} · ${originText(entry.origin)}` : undefined}>
      {entry ? <EntryStatusStrip entry={entry} /> : null}
      {entry ? <EntryMoney entry={entry} onDone={onClose} /> : null}
      {entry?.origin === 'asaas' ? (
        <p role="note" className="rounded-inner bg-sunken px-3 py-2 text-[12.5px] text-fg-3">
          Veio do Asaas e é atualizado a cada sincronização. Descrição, valor, vencimento e cliente mudam lá no Asaas; aqui só categoria, centro de custo e observação.
        </p>
      ) : null}
      <form onSubmit={onForm(action)} className="grid gap-4">
        {entry ? <input type="hidden" name="id" value={entry.id} /> : null}
        <input type="hidden" name="kind" value={kind} />
        {!entry ? (
          <SegmentedControl
            label="Tipo"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'despesa', label: 'Despesa' },
              { value: 'receita', label: 'Receita' },
            ]}
          />
        ) : null}
        <fieldset disabled={locked} className="grid gap-4">
          <Field label="Descrição" htmlFor="title">
            <Input id="title" name="title" defaultValue={entry?.title} placeholder={kind === 'receita' ? 'Mensalidade de dezembro' : 'Assinatura do CRM'} required data-autofocus={!entry || undefined} maxLength={200} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valor" htmlFor="amount">
              <Input id="amount" name="amount" inputMode="decimal" defaultValue={entry ? centsToInput(entry.amountCents) : ''} placeholder="0,00" required className="tabular-nums" />
            </Field>
            <Field label="Vencimento" htmlFor="dueOn">
              <Input id="dueOn" name="dueOn" type="date" defaultValue={entry?.dueOn ?? today} required />
            </Field>
            <Field label="Categoria" htmlFor="categoryId">
              <CategorySelect key={kind} kind={kind} value={entry?.kind === kind ? entry.categoryId : undefined} />
            </Field>
            <Field label={kind === 'receita' ? 'Entra em' : 'Sai de'} htmlFor="finAccountId">
              <FinAccountSelect value={entry?.finAccountId ?? options.finAccounts.find((a) => a.active && (kind === 'receita' ? a.kind === 'asaas' : a.kind === 'banco'))?.id} />
            </Field>
          </div>

          {!entry ? (
            <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-ctl bg-sunken px-3 text-[13px]">
              <input type="checkbox" name="paidNow" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} className="size-4 accent-[var(--accent-mark)]" />
              <span className="flex-1 whitespace-nowrap">{kind === 'receita' ? 'Já recebido' : 'Já pago'}</span>
              {paidNow ? <Input name="paidOn" type="date" defaultValue={today} aria-label="Data do pagamento" className="h-8 w-[150px]" /> : null}
            </label>
          ) : null}

          {more ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Mês de referência" htmlFor="accrualMonth" hint="O mês a que o valor pertence.">
                <Input id="accrualMonth" name="accrualMonth" type="month" defaultValue={(entry?.accrualMonth ?? today).slice(0, 7)} required />
              </Field>
              <Field label="Cliente" htmlFor="accountId">
                <Select id="accountId" name="accountId" defaultValue={entry?.accountId ?? ''}>
                  <option value="">Nenhum</option>
                  {options.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {kind === 'despesa' ? <SupplierField value={entry?.supplierId} /> : null}
              <Field label="Centro de custo" htmlFor="costCenterId">
                <Select id="costCenterId" name="costCenterId" defaultValue={entry?.costCenterId ?? ''}>
                  <option value="">Nenhum</option>
                  {options.costCenters
                    .filter((c) => c.active || c.id === entry?.costCenterId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Observação" htmlFor="note">
                  <Textarea id="note" name="note" defaultValue={entry?.note ?? ''} className="min-h-16" />
                </Field>
              </div>
            </div>
          ) : (
            <>
              <input type="hidden" name="accrualMonth" value={(entry?.accrualMonth ?? today).slice(0, 7)} />
              <button type="button" onClick={() => setMore(true)} className="w-fit cursor-pointer text-[12.5px] font-medium text-fg-3 hover:text-fg">
                Mais detalhes: cliente, fornecedor, centro de custo, mês de referência
              </button>
            </>
          )}
        </fieldset>

        {state && !state.ok ? (
          <p role="alert" className="text-[12.5px] text-bad">
            {state.error}
          </p>
        ) : null}
        {!locked ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Fechar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Salvando…' : entry ? 'Salvar' : 'Lançar'}
            </Button>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
}

function originText(origin: string) {
  return { manual: 'lançado à mão', contrato: 'gerado pelo contrato', recorrencia: 'gerado pela recorrência', importacao: 'importado', asaas: 'vindo do Asaas' }[origin] ?? origin;
}

function EntryStatusStrip({ entry }: { entry: EntryRow }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-inner bg-sunken px-4 py-3">
      <Badge tone={STATUS_TONE[entry.status]}>{STATUS_TEXT(entry)}</Badge>
      <span className="text-[12.5px] text-fg-3">
        Pago <b className="font-semibold text-fg tabular-nums">{money(entry.paidCents)}</b> de <span className="tabular-nums">{money(entry.amountCents)}</span>
      </span>
      {entry.client ? <span className="text-[12.5px] text-fg-3">{entry.client}</span> : null}
      {entry.cancelReason ? <span className="text-[12.5px] text-fg-3">Motivo: {entry.cancelReason}</span> : null}
    </div>
  );
}

/** Baixas, pagamento, estorno e cancelamento de um lançamento existente. */
function EntryMoney({ entry, onDone }: { entry: EntryRow; onDone: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof entrySettlements>> | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [payState, payAction, paying] = useActionState<Result | null, FormData>(settleEntry, null);

  useEffect(() => {
    entrySettlements(entry.id).then(setRows);
  }, [entry.id]);
  useEffect(() => {
    if (payState?.ok) {
      toast(entry.kind === 'receita' ? 'Recebimento registrado' : 'Pagamento registrado');
      router.refresh();
      onDone();
    }
  }, [payState]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (fn: () => Promise<Result>, message: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error);
      toast(message);
      router.refresh();
      onDone();
    });

  return (
    <div className="grid gap-4 border-b border-line-soft pb-5 empty:hidden">
      {entry.openCents > 0 ? (
        <form onSubmit={onForm(payAction)} className="grid gap-3">
          <h3 className="text-[13.5px] font-semibold">{entry.kind === 'receita' ? 'Registrar recebimento' : 'Registrar pagamento'}</h3>
          <input type="hidden" name="entryId" value={entry.id} />
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <Field label="Valor" htmlFor="pay-amount">
              <Input id="pay-amount" name="amount" inputMode="decimal" defaultValue={centsToInput(entry.openCents)} className="tabular-nums" />
            </Field>
            <Field label="Data" htmlFor="pay-date">
              <Input id="pay-date" name="settledOn" type="date" defaultValue={todayISO()} />
            </Field>
            <Field label="Conta" htmlFor="pay-account">
              <FinAccountSelect id="pay-account" value={entry.finAccountId} />
            </Field>
            <Button type="submit" disabled={paying} className="h-9.5">
              {entry.kind === 'receita' ? 'Recebido' : 'Pago'}
            </Button>
          </div>
          {payState && !payState.ok ? <p role="alert" className="text-[12.5px] text-bad">{payState.error}</p> : null}
        </form>
      ) : null}

      {rows?.length ? (
        <div className="grid gap-1">
          <h3 className="text-[12.5px] font-medium text-fg-3">Baixas</h3>
          {rows.map((s) => (
            <div key={s.id} className={cx('flex min-h-9 items-center gap-3 rounded-ctl px-2 text-[13px]', s.reversedAt && 'text-fg-4 line-through')}>
              <span className="w-16 tabular-nums">{shortDate(s.settledOn)}</span>
              <span className="flex-1 truncate text-fg-3">{s.finAccount ?? 'Sem conta'}</span>
              <span className="font-medium tabular-nums">{money(s.amountCents)}</span>
              {!s.reversedAt ? (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => reverseSettlement(s.id), 'Baixa estornada')}>
                  Estornar
                </Button>
              ) : (
                <span className="w-[74px] text-right text-[12px] no-underline">estornada</span>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {entry.status === 'cancelado' ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(() => restoreEntry(entry.id), 'Lançamento restaurado')}>
            Restaurar lançamento
          </Button>
        ) : entry.paidCents === 0 ? (
          canceling ? (
            <div className="flex w-full flex-wrap items-center gap-2">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo do cancelamento" className="h-8 flex-1" autoFocus />
              <Button variant="danger" size="sm" disabled={busy || !reason.trim()} onClick={() => run(() => cancelEntry(entry.id, reason), 'Lançamento cancelado')}>
                Cancelar lançamento
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setCanceling(false)}>
                Voltar
              </Button>
            </div>
          ) : (
            <Button variant="ghost" size="sm" className="text-fg-3" onClick={() => setCanceling(true)}>
              Cancelar este lançamento
            </Button>
          )
        ) : null}
      </div>
      {error ? <p role="alert" className="text-[12.5px] text-bad">{error}</p> : null}
    </div>
  );
}
