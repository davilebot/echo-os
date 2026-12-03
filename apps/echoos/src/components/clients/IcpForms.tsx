'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { approveIcp, discardIcpDraft, openIcpDraft, saveIcpDraft } from '@/app/(app)/icp-actions';
import { Label, Sheet, field } from '@/components/clients/ClientForms';
import { cx } from '@/components/cx';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import { todayISO } from '@/lib/format';

type Dimension = 'segmento' | 'regiao' | 'porte' | 'cargo' | 'area' | 'senioridade';
type Operator = 'incluir' | 'excluir' | 'obrigatorio';
const DIMS: Array<[Dimension, string]> = [['segmento', 'Segmento'], ['regiao', 'Região'], ['porte', 'Porte'], ['cargo', 'Cargo'], ['area', 'Área'], ['senioridade', 'Senioridade']];
const OPS: Array<[Operator, string]> = [['incluir', 'Buscar'], ['excluir', 'Excluir'], ['obrigatorio', 'Obrigatório']];

export type IcpDraftView = {
  id: number;
  reason: string | null;
  grayArea: string | null;
  contactsPerCompany: number | null;
  criteria: Array<{ dimension: Dimension; operator: Operator; value: string }>;
  examples: Array<{ verdict: 'entra' | 'fica_fora'; name: string; reason: string }>;
};

export function IcpActions({ accountId, hasCurrent, draft, contacts, suggestions }: { accountId: number; hasCurrent: boolean; draft: IcpDraftView | null; contacts: Array<{ id: number; name: string }>; suggestions: Record<string, string[]> }) {
  const [open, setOpen] = useState<null | 'abrir' | 'editar' | 'aprovar'>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const done = (r: { ok: boolean; error?: string }, msg: string, next: typeof open = null) => {
    if (!r.ok) return toast(r.error ?? 'Não deu certo.');
    toast(msg);
    setOpen(next);
    router.refresh();
  };
  const examplesOf = (verdict: 'entra' | 'fica_fora') => draft?.examples.filter((e) => e.verdict === verdict).map((e) => (e.reason ? `${e.name}; ${e.reason}` : e.name)).join('\n') ?? '';
  const valuesOf = (d: Dimension, o: Operator) => draft?.criteria.filter((c) => c.dimension === d && c.operator === o).map((c) => c.value).join(', ') ?? '';

  return (
    <>
      {draft ? (
        <>
          <Button variant="secondary" size="sm" onClick={() => setOpen('editar')}>Editar rascunho</Button>
          <Button size="sm" onClick={() => setOpen('aprovar')}>Registrar aprovação</Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => done(await discardIcpDraft(draft.id), 'Rascunho descartado.'))}>Descartar</Button>
        </>
      ) : (
        <Button size="sm" onClick={() => (hasCurrent ? setOpen('abrir') : start(async () => done(await openIcpDraft(accountId, ''), 'Rascunho criado.', 'editar')))}>
          {hasCurrent ? 'Revisar ICP' : 'Criar ICP'}
        </Button>
      )}

      {open === 'abrir' ? (
        <Sheet title="Revisar o ICP" onClose={() => setOpen(null)}>
          <form className="grid gap-5" action={(form) => start(async () => done(await openIcpDraft(accountId, String(form.get('reason') ?? '')), 'Rascunho criado a partir da versão vigente.', 'editar'))}>
            <Label text="Por que o ICP vai mudar?"><textarea name="reason" required autoFocus rows={3} className={cx(field, 'h-auto py-2.5 leading-relaxed')} /></Label>
            <p className="text-[13px] text-fg-3">O rascunho começa igual à versão vigente. A vigente continua valendo até o cliente aprovar a nova.</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(null)}>Cancelar</Button>
              <Button type="submit" disabled={pending}>Abrir rascunho</Button>
            </div>
          </form>
        </Sheet>
      ) : null}

      {open === 'editar' && draft ? (
        <Sheet title="Rascunho do ICP" onClose={() => setOpen(null)}>
          <form
            className="grid gap-5"
            action={(form) =>
              start(async () => {
                const criteria: Partial<Record<Dimension, Partial<Record<Operator, string>>>> = {};
                for (const [d] of DIMS) for (const [o] of OPS) (criteria[d] ??= {})[o] = String(form.get(`${d}.${o}`) ?? '');
                const n = String(form.get('contactsPerCompany') ?? '').trim();
                done(await saveIcpDraft(draft.id, { criteria, grayArea: String(form.get('grayArea') ?? ''), contactsPerCompany: n ? Number(n) : null, reason: String(form.get('reason') ?? ''), examples: { entra: String(form.get('examples.entra') ?? ''), fica_fora: String(form.get('examples.fica_fora') ?? '') } }), 'Rascunho salvo.');
              })
            }
          >
            <p className="text-[13px] text-fg-3">Separe os valores por vírgula. Um valor novo entra na lista da dimensão e fica disponível para os outros clientes.</p>
            {DIMS.map(([d, label]) => (
              <fieldset key={d} className="grid gap-2">
                <legend className="mb-1 text-[13px] font-semibold">{label}</legend>
                <datalist id={`icp-${d}`}>{(suggestions[d] ?? []).map((v) => <option key={v} value={v} />)}</datalist>
                <div className="grid gap-2 sm:grid-cols-3">
                  {OPS.map(([o, opLabel]) => (
                    <Label key={o} text={opLabel}><input name={`${d}.${o}`} list={`icp-${d}`} defaultValue={valuesOf(d, o)} className={field} /></Label>
                  ))}
                </div>
              </fieldset>
            ))}
            <Label text="Contatos por empresa"><input name="contactsPerCompany" type="number" min={1} max={50} defaultValue={draft.contactsPerCompany ?? ''} className={cx(field, 'sm:w-40')} /></Label>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-[13px] font-semibold">Exemplos</legend>
              <p className="text-[13px] text-fg-3">Uma empresa por linha, com o motivo depois do ponto e vírgula. Pode ser o nome ou o CNPJ.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Label text="Entram"><textarea name="examples.entra" rows={4} defaultValue={examplesOf('entra')} placeholder="Empresa X; mesmo perfil dos melhores clientes" className={cx(field, 'h-auto py-2.5 leading-relaxed')} /></Label>
                <Label text="Ficam fora"><textarea name="examples.fica_fora" rows={4} defaultValue={examplesOf('fica_fora')} placeholder="Empresa Y; já é cliente" className={cx(field, 'h-auto py-2.5 leading-relaxed')} /></Label>
              </div>
            </fieldset>
            <Label text="Zona cinzenta: exceções e casos de dúvida"><textarea name="grayArea" rows={3} defaultValue={draft.grayArea ?? ''} className={cx(field, 'h-auto py-2.5 leading-relaxed')} /></Label>
            <Label text="Motivo da mudança"><input name="reason" defaultValue={draft.reason ?? ''} className={field} /></Label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(null)}>Fechar</Button>
              <Button type="submit" disabled={pending}>Salvar rascunho</Button>
            </div>
          </form>
        </Sheet>
      ) : null}

      {open === 'aprovar' && draft ? (
        <Sheet title="Aprovação do cliente" onClose={() => setOpen(null)}>
          <form
            className="grid gap-5 sm:grid-cols-2"
            action={(form) =>
              start(async () =>
                done(
                  await approveIcp(draft.id, { contactId: Number(form.get('contactId')), approvedOn: String(form.get('approvedOn')), effectiveOn: String(form.get('effectiveOn')), evidenceUrl: String(form.get('evidenceUrl') ?? '') }),
                  'ICP aprovado. A versão anterior ficou no histórico.',
                ),
              )
            }
          >
            <Label text="Quem aprovou pelo cliente" className="sm:col-span-2">
              <select name="contactId" required className={field}>{contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </Label>
            <Label text="Aprovado em"><input name="approvedOn" type="date" required defaultValue={todayISO()} className={field} /></Label>
            <Label text="Começa a valer em"><input name="effectiveOn" type="date" required defaultValue={todayISO()} className={field} /></Label>
            <Label text="Link da evidência (email, mensagem, ata)" className="sm:col-span-2"><input name="evidenceUrl" type="url" placeholder="https://" className={field} /></Label>
            <p className="text-[13px] text-fg-3 sm:col-span-2">Entregas com data a partir do início de uso ficam presas a esta versão. As anteriores continuam com a versão delas.</p>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(null)}>Cancelar</Button>
              <Button type="submit" disabled={pending || !contacts.length}>Aprovar</Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}
