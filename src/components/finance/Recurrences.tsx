'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState, useTransition } from 'react';

import { saveRecurrence, toggleRecurrence, type Result } from '@/app/(app)/financeiro/actions';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Badge, Button, Field, Input, SegmentedControl, Select, cx } from '@/components/ui';
import type { RecurrenceRow } from '@/lib/finance';
import { money, shortDate, todayISO } from '@/lib/format';
import { FinAccountSelect, SupplierField, useFinance } from './FinanceProvider';
import { onForm } from '@/components/form-submit';

const centsToInput = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Lista de recorrências com a folha de criar e editar. */
export function Recurrences({ rows }: { rows: RecurrenceRow[] }) {
  const [editing, setEditing] = useState<{ row?: RecurrenceRow; key: number } | null>(null);
  const groups = [
    { title: 'Despesas fixas', list: rows.filter((r) => r.kind === 'despesa') },
    { title: 'Receitas fixas', list: rows.filter((r) => r.kind === 'receita') },
  ].filter((g) => g.list.length || g.title === 'Despesas fixas');

  return (
    <>
      <div className="flex justify-end">
        <Button variant="secondary" size="sm" onClick={() => setEditing({ key: Date.now() })}>
          Nova recorrência
        </Button>
      </div>
      {groups.map((g) => (
        <section key={g.title} className="rounded-card bg-surface shadow-surface">
          <header className="flex items-center justify-between border-b border-line-soft px-6 py-4">
            <h2 className="text-[14px] font-semibold">{g.title}</h2>
            <span className="text-[12.5px] text-fg-3 tabular-nums">{g.list.filter((r) => r.active).length} ativas</span>
          </header>
          <ul className="p-2">
            {g.list.length ? (
              g.list.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setEditing({ row: r, key: Date.now() })} className="flex min-h-[56px] w-full cursor-pointer items-center gap-4 rounded-inner px-3 py-2 text-left hover:bg-hover">
                    <span className="grid min-w-0 flex-1">
                      <span className={cx('truncate text-[13.5px] font-medium', !r.active && 'text-fg-4')}>{r.title}</span>
                      <span className="truncate text-[12px] text-fg-3">
                        {[r.category, r.supplier, `todo dia ${r.dayOfMonth}${r.frequency === 'anual' ? ` de ${shortDate(r.startOn).split(' ')[1]}` : ''}`, r.endOn ? `até ${shortDate(r.endOn)}` : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {!r.active ? <Badge>Pausada</Badge> : r.frequency === 'anual' ? <Badge tone="blue">Anual</Badge> : null}
                    <span className="w-28 text-right text-[13.5px] font-semibold tabular-nums">{money(r.amountCents)}</span>
                  </button>
                </li>
              ))
            ) : (
              <li className="px-4 py-6 text-[13px] text-fg-3">Cadastre aqui assinaturas, salários, aluguel e o que mais se repete todo mês. O sistema lança sozinho o previsto de cada mês.</li>
            )}
          </ul>
        </section>
      ))}
      {editing ? <RecurrenceSheet key={editing.key} row={editing.row} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function RecurrenceSheet({ row, onClose }: { row?: RecurrenceRow; onClose: () => void }) {
  const { options } = useFinance();
  const router = useRouter();
  const toast = useToast();
  const [kind, setKind] = useState<'receita' | 'despesa'>(row?.kind ?? 'despesa');
  const [state, action, pending] = useActionState<Result | null, FormData>(saveRecurrence, null);
  const [busy, start] = useTransition();

  useEffect(() => {
    if (state?.ok) {
      toast(row ? 'Recorrência salva' : 'Recorrência criada');
      router.refresh();
      onClose();
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const cats = options.categories.filter((c) => c.kind === kind && (c.active || c.id === row?.categoryId));
  return (
    <Sheet open onClose={onClose} title={row ? row.title : 'Nova recorrência'} description={row ? 'Mudanças valem do mês atual em diante. O que já foi pago não muda.' : 'Gera um lançamento previsto em cada período.'}>
      <form onSubmit={onForm(action)} className="grid gap-4">
        {row ? <input type="hidden" name="id" value={row.id} /> : null}
        <input type="hidden" name="kind" value={kind} />
        <SegmentedControl label="Tipo" value={kind} onChange={setKind} options={[{ value: 'despesa', label: 'Despesa' }, { value: 'receita', label: 'Receita' }]} />
        <Field label="Nome" htmlFor="r-title">
          <Input id="r-title" name="title" defaultValue={row?.title} placeholder="Assinatura do CRM" required data-autofocus={!row || undefined} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Valor" htmlFor="r-amount">
            <Input id="r-amount" name="amount" inputMode="decimal" defaultValue={row ? centsToInput(row.amountCents) : ''} placeholder="0,00" required className="tabular-nums" />
          </Field>
          <Field label="Categoria" htmlFor="r-cat">
            <Select id="r-cat" key={kind} name="categoryId" defaultValue={row?.kind === kind ? row.categoryId : ''} required>
              <option value="" disabled>
                Escolha
              </option>
              {cats
                .filter((c) => !cats.some((x) => x.parentId === c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parentId ? `${cats.find((x) => x.id === c.parentId)?.label ?? ''} › ${c.label}` : c.label}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Frequência" htmlFor="r-freq">
            <Select id="r-freq" name="frequency" defaultValue={row?.frequency ?? 'mensal'}>
              <option value="mensal">Todo mês</option>
              <option value="anual">Uma vez por ano</option>
            </Select>
          </Field>
          <Field label="Dia do vencimento" htmlFor="r-day">
            <Input id="r-day" name="dayOfMonth" type="number" min={1} max={31} defaultValue={row?.dayOfMonth ?? 5} required />
          </Field>
          <Field label="Começa em" htmlFor="r-start" hint="Na anual, o mês do início é o mês da cobrança.">
            <Input id="r-start" name="startOn" type="date" defaultValue={row?.startOn ?? todayISO()} required />
          </Field>
          <Field label="Termina em" htmlFor="r-end" hint="Deixe vazio se não tem fim.">
            <Input id="r-end" name="endOn" type="date" defaultValue={row?.endOn ?? ''} />
          </Field>
          <Field label={kind === 'receita' ? 'Entra em' : 'Sai de'} htmlFor="finAccountId">
            <FinAccountSelect value={row?.finAccountId} />
          </Field>
          {kind === 'despesa' ? (
            <SupplierField value={row?.supplierId} />
          ) : (
            <Field label="Cliente" htmlFor="r-client">
              <Select id="r-client" name="accountId" defaultValue={row?.accountId ?? ''}>
                <option value="">Nenhum</option>
                {options.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Centro de custo" htmlFor="r-cc">
            <Select id="r-cc" name="costCenterId" defaultValue={row?.costCenterId ?? ''}>
              <option value="">Nenhum</option>
              {options.costCenters.filter((c) => c.active || c.id === row?.costCenterId).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {state && !state.ok ? <p role="alert" className="text-[12.5px] text-bad">{state.error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {row ? (
            <Button
              variant="ghost"
              className="mr-auto text-fg-3"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const r = await toggleRecurrence(row.id, !row.active);
                  if (r.ok) {
                    toast(row.active ? 'Recorrência pausada' : 'Recorrência retomada');
                    router.refresh();
                    onClose();
                  }
                })
              }
            >
              {row.active ? 'Pausar' : 'Retomar'}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
