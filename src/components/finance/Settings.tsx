'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState, useTransition } from 'react';

import { saveCategory, saveCostCenter, saveFinAccount, setActive, type Result } from '@/app/(app)/financeiro/actions';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Badge, Button, Field, Input, Select, cx } from '@/components/ui';
import type { CategoryOption } from '@/lib/finance';
import { money, todayISO } from '@/lib/format';
import { useFinance } from './FinanceProvider';
import { onForm } from '@/components/form-submit';

type Edit = { type: 'categoria'; row?: CategoryOption; kind: 'receita' | 'despesa' } | { type: 'conta'; id?: number } | { type: 'centro'; id?: number };

const KIND_LABEL = { banco: 'Conta bancária', asaas: 'Asaas', cartao: 'Cartão de crédito', caixa: 'Dinheiro em caixa' } as const;
const CC_LABEL = { servico: 'Serviço', conta: 'Cliente', estrutura: 'Estrutura' } as const;

/** Cadastros do financeiro, editáveis pela tela. Nada se apaga: arquiva. */
export function FinanceSettings({ balances }: { balances: Record<number, number> }) {
  const { options } = useFinance();
  const [edit, setEdit] = useState<(Edit & { key: number }) | null>(null);
  const open = (e: Edit) => setEdit({ ...e, key: Date.now() });
  const [showArchived, setShowArchived] = useState(false);
  const vis = <T extends { active: boolean }>(list: T[]) => list.filter((x) => showArchived || x.active);

  return (
    <>
      <div className="flex justify-end">
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-fg-3">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="size-4 accent-[var(--accent-mark)]" />
          Mostrar arquivados
        </label>
      </div>

      <Block title="Contas e cartões" hint="Onde o dinheiro está ou por onde passa." onAdd={() => open({ type: 'conta' })}>
        {vis(options.finAccounts).map((a) => (
          <Row key={a.id} onClick={() => open({ type: 'conta', id: a.id })} title={a.label} sub={KIND_LABEL[a.kind as keyof typeof KIND_LABEL]} archived={!a.active} right={<span className="font-semibold tabular-nums">{money(balances[a.id] ?? 0)}</span>} />
        ))}
      </Block>

      <div className="grid gap-6 lg:grid-cols-2">
        {(['despesa', 'receita'] as const).map((kind) => {
          const cats = vis(options.categories.filter((c) => c.kind === kind));
          const groups = cats.filter((c) => !c.parentId);
          return (
            <Block key={kind} title={kind === 'despesa' ? 'Categorias de despesa' : 'Categorias de receita'} hint="Grupos e categorias, em dois níveis." onAdd={() => open({ type: 'categoria', kind })}>
              {groups.map((g) => (
                <div key={g.id}>
                  <Row onClick={() => open({ type: 'categoria', row: g, kind })} title={g.label} archived={!g.active} right={<NatureBadge c={g} />} strong />
                  {cats
                    .filter((c) => c.parentId === g.id)
                    .map((c) => (
                      <Row key={c.id} onClick={() => open({ type: 'categoria', row: c, kind })} title={c.label} archived={!c.active} right={<NatureBadge c={c} />} indent />
                    ))}
                </div>
              ))}
            </Block>
          );
        })}
      </div>

      <Block title="Centros de custo" hint="A quem o gasto pertence: um serviço, um cliente ou a estrutura da empresa." onAdd={() => open({ type: 'centro' })}>
        {vis(options.costCenters).length ? (
          vis(options.costCenters).map((c) => <Row key={c.id} onClick={() => open({ type: 'centro', id: c.id })} title={c.label} sub={CC_LABEL[c.kind as keyof typeof CC_LABEL]} archived={!c.active} />)
        ) : (
          <p className="px-4 py-5 text-[13px] text-fg-3">Nenhum centro de custo ainda.</p>
        )}
      </Block>

      {edit?.type === 'categoria' ? <CategorySheet key={edit.key} row={edit.row} kind={edit.kind} onClose={() => setEdit(null)} /> : null}
      {edit?.type === 'conta' ? <AccountSheet key={edit.key} id={edit.id} onClose={() => setEdit(null)} /> : null}
      {edit?.type === 'centro' ? <CenterSheet key={edit.key} id={edit.id} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function NatureBadge({ c }: { c: CategoryOption }) {
  if (c.isTax) return <Badge tone="amber">Imposto</Badge>;
  if (c.nature === 'fixa') return <Badge>Fixa</Badge>;
  if (c.nature === 'variavel') return <Badge tone="blue">Variável</Badge>;
  return null;
}

function Block({ title, hint, onAdd, children }: { title: string; hint: string; onAdd: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-surface shadow-surface">
      <header className="flex items-start justify-between gap-4 border-b border-line-soft px-6 py-4">
        <div>
          <h2 className="text-[14px] font-semibold">{title}</h2>
          <p className="mt-0.5 text-[12px] text-fg-3">{hint}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onAdd}>
          Adicionar
        </Button>
      </header>
      <div className="p-2">{children}</div>
    </section>
  );
}

function Row({ title, sub, right, archived, strong, indent, onClick }: { title: string; sub?: string; right?: React.ReactNode; archived?: boolean; strong?: boolean; indent?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cx('flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-inner px-3 py-1.5 text-left text-[13.5px] hover:bg-hover', indent && 'pl-8')}>
      <span className="grid min-w-0 flex-1">
        <span className={cx('truncate', strong ? 'font-semibold' : 'font-medium', archived && 'text-fg-4 line-through')}>{title}</span>
        {sub ? <span className="truncate text-[12px] text-fg-3">{sub}</span> : null}
      </span>
      {archived ? <Badge>Arquivado</Badge> : right}
    </button>
  );
}

function useSaved(state: Result | null, onClose: () => void, message: string) {
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast(message);
      router.refresh();
      onClose();
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
}

function ArchiveButton({ table, id, active, onClose }: { table: 'categoria' | 'conta' | 'centro'; id: number; active: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, start] = useTransition();
  return (
    <Button
      variant="ghost"
      className="mr-auto text-fg-3"
      disabled={busy}
      onClick={() =>
        start(async () => {
          const r = await setActive(table, id, !active);
          if (r.ok) {
            toast(active ? 'Arquivado' : 'Reativado');
            router.refresh();
            onClose();
          }
        })
      }
    >
      {active ? 'Arquivar' : 'Reativar'}
    </Button>
  );
}

function Footer({ pending, onClose, error, archive }: { pending: boolean; onClose: () => void; error?: string; archive?: React.ReactNode }) {
  return (
    <>
      {error ? <p role="alert" className="text-[12.5px] text-bad">{error}</p> : null}
      <div className="flex items-center justify-end gap-2">
        {archive}
        <Button variant="ghost" onClick={onClose}>
          Fechar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </>
  );
}

function CategorySheet({ row, kind, onClose }: { row?: CategoryOption; kind: 'receita' | 'despesa'; onClose: () => void }) {
  const { options } = useFinance();
  const [state, action, pending] = useActionState<Result | null, FormData>(saveCategory, null);
  useSaved(state, onClose, 'Categoria salva');
  const hasKids = row ? options.categories.some((c) => c.parentId === row.id) : false;
  const groups = options.categories.filter((c) => c.kind === kind && !c.parentId && c.id !== row?.id && c.active);
  return (
    <Sheet open onClose={onClose} title={row ? row.label : kind === 'despesa' ? 'Nova categoria de despesa' : 'Nova categoria de receita'}>
      <form onSubmit={onForm(action)} className="grid gap-4">
        {row ? <input type="hidden" name="id" value={row.id} /> : null}
        <input type="hidden" name="kind" value={kind} />
        <Field label="Nome" htmlFor="c-name">
          <Input id="c-name" name="name" defaultValue={row?.label} required data-autofocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dentro do grupo" htmlFor="c-parent" hint={hasKids ? 'Este já é um grupo.' : 'Vazio para ser um grupo.'}>
            <Select id="c-parent" name="parentId" defaultValue={row?.parentId ?? ''} disabled={hasKids}>
              <option value="">Nenhum (é um grupo)</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </Select>
          </Field>
          {kind === 'despesa' ? (
            <Field label="Natureza" htmlFor="c-nature" hint="Fixa se repete todo mês; variável acompanha o volume.">
              <Select id="c-nature" name="nature" defaultValue={row?.nature ?? ''}>
                <option value="">Não definida</option>
                <option value="fixa">Fixa</option>
                <option value="variavel">Variável</option>
              </Select>
            </Field>
          ) : null}
        </div>
        <label className="flex cursor-pointer items-center gap-3 rounded-ctl bg-sunken px-3 py-2.5 text-[13px]">
          <input type="checkbox" name="isTax" defaultChecked={row?.isTax} className="size-4 accent-[var(--accent-mark)]" />
          É imposto sobre o faturamento (sai da receita bruta no resultado)
        </label>
        <Footer pending={pending} onClose={onClose} error={state && !state.ok ? state.error : undefined} archive={row ? <ArchiveButton table="categoria" id={row.id} active={row.active} onClose={onClose} /> : null} />
      </form>
    </Sheet>
  );
}

function AccountSheet({ id, onClose }: { id?: number; onClose: () => void }) {
  const { options } = useFinance();
  const row = options.finAccounts.find((a) => a.id === id);
  const [kind, setKind] = useState(row?.kind ?? 'banco');
  const [state, action, pending] = useActionState<Result | null, FormData>(saveFinAccount, null);
  useSaved(state, onClose, 'Conta salva');
  const opening = row ? (row.openingCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
  return (
    <Sheet open onClose={onClose} title={row ? row.label : 'Nova conta'} description="O saldo atual é o inicial mais tudo o que entrou e saiu desde a data do saldo.">
      <form onSubmit={onForm(action)} className="grid gap-4">
        {row ? <input type="hidden" name="id" value={row.id} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome" htmlFor="a-name">
            <Input id="a-name" name="name" defaultValue={row?.label} placeholder="Conta principal" required data-autofocus />
          </Field>
          <Field label="Tipo" htmlFor="a-kind">
            <Select id="a-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              {Object.entries(KIND_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Saldo inicial" htmlFor="a-open" hint={kind === 'cartao' ? 'Fatura em aberto, com sinal de menos.' : 'Use menos para saldo negativo.'}>
            <Input id="a-open" name="opening" inputMode="decimal" defaultValue={opening} placeholder="0,00" className="tabular-nums" />
          </Field>
          <Field label="Saldo em" htmlFor="a-on">
            <Input id="a-on" name="openingOn" type="date" defaultValue={row?.openingOn ?? todayISO()} required />
          </Field>
          {kind === 'cartao' ? (
            <>
              <Field label="Dia do fechamento" htmlFor="a-close">
                <Input id="a-close" name="closingDay" type="number" min={1} max={31} defaultValue={row?.closingDay ?? ''} />
              </Field>
              <Field label="Dia do vencimento" htmlFor="a-due">
                <Input id="a-due" name="dueDay" type="number" min={1} max={31} defaultValue={row?.dueDay ?? ''} />
              </Field>
            </>
          ) : null}
        </div>
        <Footer pending={pending} onClose={onClose} error={state && !state.ok ? state.error : undefined} archive={row ? <ArchiveButton table="conta" id={row.id} active={row.active} onClose={onClose} /> : null} />
      </form>
    </Sheet>
  );
}

function CenterSheet({ id, onClose }: { id?: number; onClose: () => void }) {
  const { options } = useFinance();
  const row = options.costCenters.find((c) => c.id === id);
  const [state, action, pending] = useActionState<Result | null, FormData>(saveCostCenter, null);
  useSaved(state, onClose, 'Centro de custo salvo');
  return (
    <Sheet open onClose={onClose} title={row ? row.label : 'Novo centro de custo'}>
      <form onSubmit={onForm(action)} className="grid gap-4">
        {row ? <input type="hidden" name="id" value={row.id} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome" htmlFor="cc-name">
            <Input id="cc-name" name="name" defaultValue={row?.label} placeholder="Prospecção" required data-autofocus />
          </Field>
          <Field label="Tipo" htmlFor="cc-kind">
            <Select id="cc-kind" name="kind" defaultValue={row?.kind ?? 'servico'}>
              {Object.entries(CC_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Footer pending={pending} onClose={onClose} error={state && !state.ok ? state.error : undefined} archive={row ? <ArchiveButton table="centro" id={row.id} active={row.active} onClose={onClose} /> : null} />
      </form>
    </Sheet>
  );
}
