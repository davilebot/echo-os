'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';

import { discardHandoff, importFichas, publishHandoff, reconcileHandoffs, retryHandoffBilling, type BillingChoice } from '@/app/(app)/account-actions';
import { useToast } from '@/components/toast';
import { Badge, Button } from '@/components/ui';
import { money, shortDate, todayISO } from '@/lib/format';
import type { PendingHandoff } from '@/lib/handoff';
import { ClientSheet, Label, SectionTitle, field, type ServiceOption } from './ClientForms';

type Option = { id: number; name: string };
type Issue = { id: number; title: string; error: string | null; accountId: number | null };

const PAY: Array<[BillingChoice['billingType'], string]> = [['BOLETO', 'Boleto'], ['PIX', 'Pix'], ['CREDIT_CARD', 'Cartão de crédito'], ['UNDEFINED', 'O cliente escolhe']];

/** Primeiro vencimento: o dia de cobrança no mês que vem, ou daqui a 7 dias. */
function firstDue(day: number | null): string {
  const today = todayISO();
  if (!day) return new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
  const [y, m] = today.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, day));
  return next.toISOString().slice(0, 10);
}

/**
 * Contratos assinados no Autentique esperando a diretoria. Publicar cria o
 * cliente de verdade, com rotinas e cobrança no Asaas; descartar some com a sugestão.
 */
export function HandoffInbox({ items, issues, people, segments, meId, services }: { items: PendingHandoff[]; issues: Issue[]; people: Option[]; segments: Option[]; meId: number; services: ServiceOption[] }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState<PendingHandoff | null>(null);
  const [busy, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);

  const act = (call: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const r = await call();
      if (!r.ok) return toast(r.error ?? 'Não deu certo.');
      toast(done);
      router.refresh();
    });

  return (
    <section id="aprovar" className="grid gap-3 rounded-card bg-surface p-5 shadow-surface">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em]">Contratos assinados para revisar</h2>
          <p className="text-[12.5px] text-fg-3">
            {items.length ? `${items.length} ${items.length === 1 ? 'contrato chegou' : 'contratos chegaram'} do Autentique. Revise para criar o cliente.` : 'Quando um contrato terminar de ser assinado no Autentique, ele aparece aqui.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await reconcileHandoffs();
                if (!r.ok) return toast(r.error);
                toast(r.created ? `${r.created} ${r.created === 1 ? 'contrato novo' : 'contratos novos'}` : 'Nenhum contrato novo');
                router.refresh();
              })
            }
          >
            Buscar no Autentique
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => file.current?.click()}>
            Importar fichas do Tally
          </Button>
          <input
            ref={file}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const form = new FormData();
              form.set('arquivo', f);
              start(async () => {
                const r = await importFichas(form);
                if (!r.ok) return toast(r.error);
                toast(`${r.added} ${r.added === 1 ? 'ficha nova' : 'fichas novas'} de ${r.total}`);
                router.refresh();
              });
            }}
          />
        </div>
      </header>

      {items.length ? (
        <ul className="grid gap-1">
          {items.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-3 rounded-inner px-3 py-3 hover:bg-hover">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium" title={h.title}>{h.prefill.tradeName}</p>
                <p className="truncate text-[12px] text-fg-3" title={h.title}>
                  {h.title}, assinado em {shortDate(h.signedOn)}
                </p>
              </div>
              {h.prefill.existingAccount ? <Badge tone="amber">Já é cliente</Badge> : h.prefill.fichaFound ? <Badge tone="green">Com ficha</Badge> : <Badge>Sem ficha</Badge>}
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => discardHandoff(h.id), 'Sugestão descartada')}>
                  Descartar
                </Button>
                {h.prefill.existingAccount ? (
                  <Button size="sm" variant="secondary" onClick={() => router.push(`/clientes/${h.prefill.existingAccount!.id}?aba=servicos`)}>
                    Abrir cliente
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setOpen(h)}>Revisar</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {issues.length ? (
        <ul className="grid gap-1 border-t border-line-soft pt-3">
          {issues.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium">Cobrança no Asaas não criada: {i.title}</p>
                <p className="text-[12px] text-bad">{i.error}</p>
              </div>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => retryHandoffBilling(i.id), 'Cobrança criada no Asaas')}>
                Tentar de novo
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {open ? <PublishSheet handoff={open} people={people} segments={segments} meId={meId} services={services} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

function PublishSheet({ handoff: h, onClose, ...options }: { handoff: PendingHandoff; people: Option[]; segments: Option[]; meId: number; services: ServiceOption[]; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const p = h.prefill;
  const [bill, setBill] = useState(true);
  const facts = [
    p.client ? `Assinou pelo cliente: ${p.client.name}${p.client.email ? ` (${p.client.email})` : ''}` : null,
    p.financeName || p.financePhone ? `Financeiro: ${[p.financeName, p.financePhone].filter(Boolean).join(', ')}` : null,
    p.billingRule ? `Regra de faturamento: ${p.billingRule}` : null,
    p.address ? `Endereço: ${p.address}` : null,
  ].filter(Boolean);
  return (
    <ClientSheet
      {...options}
      title="Publicar cliente"
      submitLabel={bill ? 'Publicar e cobrar no Asaas' : 'Publicar cliente'}
      onClose={onClose}
      initial={{
        tradeName: p.tradeName,
        cnpj: p.cnpj,
        city: p.city,
        uf: p.uf,
        contract: { startOn: h.signedOn, endOn: null, autoRenew: false, billingDay: p.billingDay, loyaltyMonths: null, adjustIndex: null, adjustMonth: null, documentUrl: `${window.location.origin}/api/autentique/${h.documentId}` },
      }}
      note={
        <div className="grid gap-1 rounded-inner bg-sunken px-4 py-3 text-[12.5px] text-fg-2">
          <p className="font-medium text-fg">{h.title}</p>
          {facts.map((f) => <p key={f}>{f}</p>)}
          {!p.fichaFound ? <p className="text-fg-3">Nenhuma ficha do Tally com o email de quem assinou. Confira CNPJ e cidade.</p> : null}
        </div>
      }
      extra={(totals) => (
        <>
          <SectionTitle>Cobrança no Asaas</SectionTitle>
          <Label text="Email do financeiro do cliente" className="sm:col-span-2" hint="Vira o contato financeiro do cliente e recebe boleto e recibo do Asaas."><input name="billingEmail" type="email" defaultValue={p.financeEmail ?? p.client?.email ?? ''} className={field} /></Label>
          <label className="flex items-center gap-2.5 text-[13.5px] sm:col-span-2">
            <input type="checkbox" checked={bill} onChange={(e) => setBill(e.target.checked)} className="size-4 accent-[var(--pri)]" /> Criar o cliente e a assinatura no Asaas ao publicar
          </label>
          {bill ? (
            <>
              <Label text="Forma de pagamento">
                <select name="billingType" defaultValue="BOLETO" className={field}>
                  {PAY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </Label>
              <Label text="Primeiro vencimento"><input name="firstDueOn" type="date" required defaultValue={firstDue(p.billingDay)} className={field} /></Label>
              <p className="text-[12.5px] text-fg-3 sm:col-span-2">
                {totals.monthly ? `Assinatura mensal de ${money(totals.monthly)}` : 'Sem valor mensal: nenhuma assinatura será criada'}
                {totals.once ? `, mais uma cobrança de ${money(totals.once)} na contratação` : ''}.
              </p>
            </>
          ) : null}
        </>
      )}
      onSubmit={async (input, form) => {
        const r = await publishHandoff(h.id, input, { create: bill, billingType: String(form.get('billingType') ?? 'BOLETO') as BillingChoice['billingType'], firstDueOn: String(form.get('firstDueOn') ?? ''), email: String(form.get('billingEmail') ?? '') });
        if (!r.ok) return toast(r.error);
        toast(r.asaasError ? `Cliente publicado. O Asaas recusou a cobrança: ${r.asaasError}` : bill ? 'Cliente publicado e cobrança criada no Asaas' : 'Cliente publicado');
        onClose();
        router.push(`/clientes/${r.accountId}?aba=servicos`);
      }}
    />
  );
}
