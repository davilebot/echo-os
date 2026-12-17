'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition, type ReactNode } from 'react';

import { getTaskDetail, type TaskDetail } from '@/app/(app)/task-detail';
import { addCheck, addComment, answerDecision, deleteComment, blockTask, completeTask, resolveBlock, saveTaskDescription, startTask, toggleCheck, updateTask } from '@/app/(app)/task-actions';
import { cx } from '@/components/cx';
import { BlockEditor } from '@/components/editor/BlockEditor';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, Button, ProgressBar, Select, Textarea } from '@/components/ui';
import { recordDelivery, removeDelivery, reviewDelivery } from '@/app/(app)/delivery-actions';
import { cnpjLabel, dueLabel, initials, isFullDate, plural, relativeTime, shiftedNote, shortDate, todayISO } from '@/lib/format';
import { onForm } from '@/components/form-submit';

type Result = { ok: true } | { ok: false; error: string };

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-9 grid-cols-[132px_1fr] items-center gap-3 text-[13px]">
      <span className="text-fg-3">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const field = 'h-9 w-full rounded-ctl bg-surface px-3 text-[13px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';
const quiet = 'h-8 w-full cursor-pointer rounded-ctl bg-transparent px-2 text-[13px] hover:bg-hover focus:bg-sunken focus:outline-none';

function Section({ title, count, children, action }: { title: string; count?: number; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="grid gap-2 border-t border-line-soft pt-5">
      <header className="flex items-center gap-2">
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {count !== undefined ? <span className="text-[12px] font-semibold text-fg-3 tabular-nums">{count}</span> : null}
        {action ? <div className="ml-auto">{action}</div> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * A tarefa aberta ao lado da visão, sem sair dela (?tarefa=ID em qualquer tela).
 * Propriedades no topo, um botão principal, e tudo o que cruza: checklist,
 * dependências, entregas por CNPJ, quem menciona, atividade.
 */
export function TaskPanel() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const id = Number(params.get('tarefa')) || null;
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [blocking, setBlocking] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [newCheck, setNewCheck] = useState('');
  // Marca na hora; o servidor confirma depois. Some quando a tarefa recarrega.
  const [checks, setChecks] = useState<Record<number, boolean>>({});

  const load = useCallback(async () => {
    if (!id) return;
    const detail = await getTaskDetail(id);
    setMissing(!detail);
    setTask(detail);
    setChecks({});
  }, [id]);

  useEffect(() => {
    setTask(null);
    setBlocking(false);
    void load();
  }, [load]);

  const close = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete('tarefa');
    router.push(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  useEffect(() => {
    if (!id) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target as HTMLElement).closest('.ProseMirror')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, close]);

  if (!id) return null;

  const run = (action: () => Promise<Result | void>, success?: string) =>
    startTransition(async () => {
      const result = await action();
      if (result && !result.ok) toast(result.error);
      else if (success) toast(success);
      await load();
      router.refresh();
    });

  const open = (taskId: number) => {
    const next = new URLSearchParams(params);
    next.set('tarefa', String(taskId));
    router.push(`${pathname}?${next}`, { scroll: false });
  };

  const done = task ? task.category === 'concluido' || task.category === 'cancelado' : false;
  const required = task?.checklist.filter((c) => c.required && !(checks[c.id] ?? c.done)).length ?? 0;
  const due = task ? dueLabel(task.dueOn, done) : null;

  return (
    <>
      <button type="button" aria-label="Fechar tarefa" onClick={close} className="fixed inset-0 z-[70] bg-[var(--scrim)] animate-[fade-in_200ms] lg:hidden" />
      <aside
        role="dialog"
        aria-label={task?.title ?? 'Tarefa'}
        className="fixed inset-y-0 right-0 z-[71] flex w-full flex-col bg-surface shadow-pop animate-[slide-in_240ms_var(--ease-out)] sm:w-[min(600px,100%)] lg:inset-y-2 lg:right-2 lg:rounded-sheet"
      >
        <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3 text-[12.5px] text-fg-3">
          {task ? (
            <nav aria-label="Onde está" className="flex min-w-0 items-center gap-1.5 truncate">
              {task.account ? (
                <>
                  <Link href={`/clientes/${task.account.id}`} className="truncate hover:text-fg">{task.account.name}</Link>
                  <span>/</span>
                </>
              ) : (
                <>
                  <span>{task.space}</span>
                  <span>/</span>
                </>
              )}
              <Link href={`/projetos/${task.project.id}`} className="truncate hover:text-fg">{task.service ?? task.project.name}</Link>
            </nav>
          ) : (
            <span>Carregando…</span>
          )}
          <button type="button" onClick={close} aria-label="Fechar" className="ml-auto grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-fill-soft text-fg-2 hover:text-fg">
            <Icon name="fechar" className="size-4" />
          </button>
        </header>

        {missing ? (
          <p className="p-6 text-[13px] text-fg-3">Esta tarefa não existe ou você não tem acesso a ela.</p>
        ) : !task ? (
          <div className="grid gap-3 p-6">
            <div className="h-8 w-2/3 animate-pulse rounded-ctl bg-fill" />
            <div className="h-40 animate-pulse rounded-ctl bg-fill-soft" />
          </div>
        ) : (
          <div key={task.id} className={cx('grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-y-auto px-5 pt-4 pb-10', pending && 'opacity-80')}>
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="gray">{task.typeName}</Badge>
                {task.block ? <Badge tone="lilac" dot>Bloqueada</Badge> : null}
                {due && due.tone !== 'gray' ? <Badge tone={due.tone}>{due.text}</Badge> : null}
                {task.routine ? <span className="text-[12px] text-fg-4">Passo {task.routine.step} de {task.routine.total} da rotina {task.routine.name}</span> : null}
              </div>
              {/* Textarea que cresce com o texto: título longo quebra a linha em vez de sumir no celular. */}
              <textarea
                defaultValue={task.title}
                aria-label="Título"
                rows={1}
                onBlur={(e) => e.target.value !== task.title && run(() => updateTask(task.id, 'title', e.target.value))}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  (e.target as HTMLTextAreaElement).blur();
                }}
                className="w-full resize-none rounded-ctl bg-transparent font-display text-[22px] leading-tight font-semibold tracking-[-0.025em] text-balance outline-none [field-sizing:content] focus:bg-sunken"
              />
            </div>

            {/* Uma ação principal, que muda com o estado. */}
            <div className="flex flex-wrap items-center gap-2">
              {task.block ? (
                <Button capsule onClick={() => run(() => resolveBlock(task.block!.id), 'Bloqueio resolvido')}>Resolver bloqueio</Button>
              ) : done ? (
                <Badge tone="green" dot>{task.answer ? `Respondida: ${task.answer === 'sim' ? 'Sim' : 'Não'}` : 'Concluída'}</Badge>
              ) : task.routine?.kind === 'decisao' ? (
                <>
                  <Button capsule onClick={() => run(() => answerDecision(task.id, 'sim'), 'Resposta registrada. A rotina seguiu.')}>Sim</Button>
                  <Button variant="secondary" onClick={() => run(() => answerDecision(task.id, 'nao'), 'Resposta registrada. A rotina seguiu.')}>Não</Button>
                </>
              ) : (
                <>
                  {/* Concluir direto, sem passar por Iniciar: tarefa curta se resolve num clique. */}
                  {/* Tarefa de entrega: a ação principal é registrar o que foi entregue; dali dá para concluir junto. */}
                  {task.delivery ? (
                    <Button capsule onClick={() => { setDelivering(true); requestAnimationFrame(() => document.getElementById('registrar-entrega')?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }}>
                      {task.delivery.counted ? 'Registrar entrega' : 'Registrar sessão'}
                    </Button>
                  ) : null}
                  <Button capsule={!task.delivery} variant={task.delivery ? 'secondary' : undefined} disabled={required > 0} title={required ? 'Falta item obrigatório do checklist' : undefined} onClick={() => run(() => completeTask(task.id), 'Tarefa concluída')}>
                    Concluir
                  </Button>
                  {task.category === 'a_fazer' ? <Button variant="secondary" onClick={() => run(() => startTask(task.id), 'Tarefa em andamento')}>Iniciar</Button> : null}
                </>
              )}
              {!task.block && !done && task.routine?.kind !== 'decisao' ? (
                <Button variant="secondary" onClick={() => setBlocking((v) => !v)}>
                  <Icon name="bloqueio" className="size-4" /> Bloquear
                </Button>
              ) : null}
              {/* Passo ligado ao ICP leva direto ao ICP do cliente, onde ele é montado e aprovado. */}
              {task.account && !done && task.routine?.icp ? (
                <Link href={`/clientes/${task.account.id}?aba=icp`} className="inline-flex h-9 items-center rounded-full px-3 text-[13px] font-medium text-accent hover:bg-hover">
                  Abrir o ICP
                </Link>
              ) : null}
              {task.routine?.kind === 'decisao' && !done && task.routine.yes ? (
                <span className="basis-full text-[12px] text-fg-3">
                  Sim: {task.routine.yes}. Não: {task.routine.no}.
                  {task.before.some((d) => !d.done) ? ` Antes, conclua "${task.before.find((d) => !d.done)!.title}".` : ''}
                </span>
              ) : null}
              {required > 0 && !done && !task.block ? <span className="text-[12px] text-fg-3">{required === 1 ? 'Falta 1 item obrigatório' : `Faltam ${required} itens obrigatórios`}</span> : null}
            </div>

            {task.block ? (
              <div className="rounded-inner bg-lilac-soft px-4 py-3 text-[13px]">
                <b className="font-semibold">Bloqueada: {task.block.reason}.</b> Aguardando {task.block.waitingOn}, desde {relativeTime(task.block.openedAt)}.
                {task.block.note ? <p className="mt-1 text-fg-2">{task.block.note}</p> : null}
              </div>
            ) : null}

            {blocking ? (
              <form
                className="grid gap-2 rounded-inner bg-sunken p-3"
                onSubmit={onForm((form) => {
                  setBlocking(false);
                  run(() => blockTask(task.id, Number(form.get('reason')), form.get('waiting') as 'cliente', String(form.get('note') ?? '')), 'Tarefa bloqueada');
                })}
              >
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select name="reason" aria-label="Motivo" required defaultValue="">
                    <option value="" disabled>Motivo</option>
                    {task.blockReasons.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </Select>
                  <Select name="waiting" aria-label="Aguardando quem" defaultValue="cliente">
                    <option value="cliente">Aguardando o cliente</option>
                    <option value="interno">Aguardando alguém da Echo</option>
                    <option value="terceiro">Aguardando terceiro</option>
                  </Select>
                </div>
                <Textarea name="note" rows={2} placeholder="O que falta, em uma frase" />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setBlocking(false)}>Cancelar</Button>
                  <Button type="submit">Bloquear</Button>
                </div>
              </form>
            ) : null}

            <div className="grid gap-0.5">
              <Prop label="Status">
                <select aria-label="Status" value={task.statusId} onChange={(e) => run(() => updateTask(task.id, 'statusId', Number(e.target.value)))} className={quiet}>
                  {task.options.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Prop>
              <Prop label="Responsável">
                <select aria-label="Responsável" value={task.assigneeId ?? ''} onChange={(e) => run(() => updateTask(task.id, 'assigneeId', e.target.value ? Number(e.target.value) : null))} className={quiet}>
                  <option value="">Ninguém</option>
                  {task.options.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Prop>
              <Prop label="Prazo">
                <input type="date" aria-label="Prazo" defaultValue={task.dueOn ?? ''} onChange={(e) => {
                    const due = e.target.value;
                    if (due && !isFullDate(due)) return;
                    run(async () => {
                      const result = await updateTask(task.id, 'dueOn', due || null);
                      if (result.ok && result.moved) toast(shiftedNote(result.moved));
                      return result;
                    });
                  }} className={quiet} />
              </Prop>
              <Prop label="Prioridade">
                <select aria-label="Prioridade" value={task.priorityId ?? ''} onChange={(e) => run(() => updateTask(task.id, 'priorityId', e.target.value ? Number(e.target.value) : null))} className={quiet}>
                  <option value="">Sem prioridade</option>
                  {task.options.priorities.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Prop>
              {task.account ? (
                <Prop label="Cliente">
                  <Link href={`/clientes/${task.account.id}`} className="mention">@{task.account.name}</Link>
                </Prop>
              ) : null}
            </div>


            <Section title="Checklist" count={task.checklist.length}>
              <ul className="grid">
                {task.checklist.map((item) => (
                  <li key={item.id}>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-ctl px-2 text-[13.5px] hover:bg-hover">
                      <input
                        type="checkbox"
                        checked={checks[item.id] ?? item.done}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setChecks((all) => ({ ...all, [item.id]: on }));
                          run(() => toggleCheck(item.id, on));
                        }}
                        className="size-4 accent-[var(--pri)]"
                      />
                      <span className={cx((checks[item.id] ?? item.done) && 'text-fg-3 line-through')}>{item.text}</span>
                      {item.required ? <span className="ml-auto text-[11px] text-fg-4">obrigatório</span> : null}
                    </label>
                  </li>
                ))}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={onForm(() => {
                  const text = newCheck;
                  setNewCheck('');
                  run(() => addCheck(task.id, text, false));
                })}
              >
                <input value={newCheck} onChange={(e) => setNewCheck(e.target.value)} placeholder="Adicionar item" className="h-9 flex-1 rounded-ctl bg-sunken px-3 text-[13px] outline-none placeholder:text-fg-4" />
              </form>
            </Section>

            {task.before.length || task.after.length ? (
              <Section title="Dependências">
                <ul className="grid gap-0.5 text-[13px]">
                  {task.before.map((d) => (
                    <li key={`b${d.id}`}>
                      <button type="button" onClick={() => open(d.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-ctl px-2 text-left hover:bg-hover">
                        <span className="w-24 shrink-0 text-fg-3">Depende de</span>
                        <span className={cx('min-w-0 truncate', d.done && 'text-fg-3 line-through')}>{d.title}</span>
                        {!d.done ? <Badge tone="amber" className="ml-auto">Esperando</Badge> : null}
                      </button>
                    </li>
                  ))}
                  {task.after.map((d) => (
                    <li key={`a${d.id}`}>
                      <button type="button" onClick={() => open(d.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-ctl px-2 text-left hover:bg-hover">
                        <span className="w-24 shrink-0 text-fg-3">Libera</span>
                        <span className="truncate">{d.title}</span>
                        <span className="ml-auto shrink-0 text-[12px] text-fg-4">{d.lag ? `${d.lag} dias depois` : 'no mesmo dia'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {task.delivery || task.deliveries.length ? (
              <Section title="Entregas" count={task.deliveries.length} action={task.delivery && !done ? <Button variant="secondary" size="sm" onClick={() => setDelivering((v) => !v)}>{task.delivery.counted ? 'Registrar entrega' : 'Registrar sessão'}</Button> : null}>
                {task.delivery?.volume ? (
                  <div className="grid gap-1.5">
                    <ProgressBar done={Math.min(task.delivery.delivered, task.delivery.volume)} total={task.delivery.volume} label="Entregue no ciclo" />
                    <p className="text-[12.5px] text-fg-3">
                      {task.delivery.delivered} de {task.delivery.volume} {task.delivery.unit} no ciclo.{' '}
                      {task.delivery.delivered >= task.delivery.volume ? <b className="font-medium text-fg">Volume fechado.</b> : <>Saldo: <b className="font-medium text-fg">{task.delivery.volume - task.delivery.delivered}</b>.</>}
                    </p>
                  </div>
                ) : null}
                {delivering && task.delivery ? (
                  <form
                    id="registrar-entrega"
                    className="grid gap-2 rounded-inner bg-sunken p-3"
                    onSubmit={onForm((form) =>
                      run(async () => {
                        const q = String(form.get('quantity') ?? '').trim();
                        const r = await recordDelivery(task.id, { deliveredOn: String(form.get('deliveredOn')), quantity: q ? Number(q) : null, link: String(form.get('link') ?? ''), companies: String(form.get('companies') ?? ''), topic: String(form.get('topic') ?? ''), requestKey: String(form.get('requestKey') ?? '') });
                        if (!r.ok) return r;
                        setDelivering(false);
                        // Registrar e concluir num clique só: o caso comum de quem fecha o ciclo ou fez a sessão.
                        return form.get('finish') ? completeTask(task.id) : r;
                      }, form.get('finish') ? 'Registrado e concluído' : task.delivery?.counted ? 'Parcial registrada' : 'Sessão registrada')
                    )}
                  >
                    <input type="hidden" name="requestKey" defaultValue={crypto.randomUUID()} />
                    {task.delivery.counted ? (
                      <>
                        <div className="grid gap-2 sm:grid-cols-[150px_120px_1fr]">
                          <input name="deliveredOn" type="date" aria-label="Data da entrega" required defaultValue={todayISO()} className={field} />
                          <input name="quantity" type="number" min={1} aria-label={`Quantidade de ${task.delivery.unit}`} placeholder="Quantidade" className={field} />
                          <input name="link" type="url" aria-label="Link do arquivo" placeholder="Link do arquivo (https://)" className={field} />
                        </div>
                        <Textarea name="companies" rows={3} aria-label="CNPJs da entrega" placeholder="Opcional: cole um CNPJ por linha, com o nome depois. Assim a repetição entre parciais aparece sozinha e a quantidade sai da lista." />
                      </>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
                        <input name="deliveredOn" type="date" aria-label="Data em que aconteceu" required defaultValue={todayISO()} className={field} />
                        <input name="topic" required list="temas-da-sessao" autoComplete="off" aria-label="Tema tratado" placeholder="Tema tratado" className={field} />
                        <datalist id="temas-da-sessao">{task.delivery.topics.map((t) => <option key={t} value={t} />)}</datalist>
                        <input name="link" type="url" aria-label="Link do material" placeholder="Link do material usado (https://)" className={cx(field, 'sm:col-span-2')} />
                      </div>
                    )}
                    {task.delivery.requiresIcp ? <p className="text-[12px] text-fg-3">A parcial fica ligada ao ICP aprovado que valia na data da entrega.</p> : null}
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" onClick={() => setDelivering(false)}>Cancelar</Button>
                      <Button type="submit" variant="secondary" disabled={pending}>Registrar</Button>
                      <Button type="submit" name="finish" value="1" disabled={pending || required > 0} title={required ? 'Falta item obrigatório do checklist' : undefined}>Registrar e concluir</Button>
                    </div>
                  </form>
                ) : null}
                <div className="grid gap-3">
                  {task.deliveries.map((d) => {
                    const dup = d.items.filter((i) => i.duplicate).length;
                    const qty = d.declared ?? d.items.filter((i) => i.status !== 'rejeitado').length;
                    return (
                      <div key={d.id} className="overflow-hidden rounded-inner ring-1 ring-line-soft">
                        <div className="flex flex-wrap items-center gap-2 bg-sunken px-3 py-2 text-[12.5px]">
                          <b className="font-semibold">{shortDate(d.on)}</b>
                          {d.topic ? <span>{d.topic}</span> : null}
                          {task.delivery?.counted !== false ? <span className="text-fg-3">{qty} {task.delivery?.unit ?? d.type}</span> : null}
                          {d.icp ? <span className="text-fg-3">ICP v{d.icp}</span> : null}
                          {d.link ? <a href={d.link} target="_blank" rel="noreferrer" className="text-accent hover:underline">{task.delivery?.counted === false ? 'material' : 'arquivo'}</a> : null}
                          {dup ? <Badge tone="amber">{dup === 1 ? '1 repetida' : `${dup} repetidas`}</Badge> : null}
                          {d.review ? <Badge tone={d.review.rejected ? 'amber' : 'green'}>{plural(d.review.approved, 'aprovada', 'aprovadas')}, {plural(d.review.rejected, 'rejeitada', 'rejeitadas')}</Badge> : task.delivery?.requiresReview ? <Badge tone="gray">Sem conferência</Badge> : null}
                          {d.review?.rejected && d.review.reasonId ? <span className="text-fg-3">{task.delivery?.rejectReasons.find((r) => r.id === d.review!.reasonId)?.label}</span> : null}
                          <span className="ml-auto flex items-center gap-3">
                            {task.delivery?.requiresReview ? (
                              <button type="button" onClick={() => setReviewing(reviewing === d.id ? null : d.id)} className="cursor-pointer font-medium text-accent hover:underline">Conferir</button>
                            ) : null}
                            {!done ? (
                              <button type="button" onClick={() => run(() => removeDelivery(d.id), 'Registro desfeito')} className="cursor-pointer text-fg-3 hover:text-bad hover:underline">Desfazer</button>
                            ) : null}
                          </span>
                        </div>
                        {reviewing === d.id ? (
                          <form
                            className="grid gap-2 border-t border-line-soft p-3"
                            onSubmit={onForm((form) =>
                              run(async () => {
                                const r = await reviewDelivery(d.id, { approved: Number(form.get('approved') || 0), rejected: Number(form.get('rejected') || 0), reasonId: Number(form.get('reasonId')) || null, note: String(form.get('note') ?? '') });
                                if (r.ok) setReviewing(null);
                                return r;
                              }, 'Conferência registrada')
                            )}
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <input name="approved" type="number" min={0} aria-label="Aprovadas" placeholder="Aprovadas" defaultValue={d.review?.approved ?? qty} className={field} />
                              <input name="rejected" type="number" min={0} aria-label="Rejeitadas" placeholder="Rejeitadas" defaultValue={d.review?.rejected ?? 0} className={field} />
                            </div>
                            {task.delivery?.rejectReasons.length ? (
                              <select name="reasonId" aria-label="Motivo principal das rejeições" defaultValue={d.review?.reasonId ?? ''} className={field}>
                                <option value="">Motivo principal das rejeições (se houver)</option>
                                {task.delivery.rejectReasons.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                              </select>
                            ) : null}
                            <input name="note" aria-label="Observação da conferência" placeholder="O que apareceu na conferência" defaultValue={d.review?.note ?? ''} className={field} />
                            <div className="flex justify-end"><Button type="submit" size="sm" disabled={pending}>Salvar conferência</Button></div>
                          </form>
                        ) : null}
                        {d.items.length ? (
                          <ul className="max-h-56 overflow-y-auto text-[12.5px]">
                            {[...d.items].sort((x, y) => Number(y.duplicate) - Number(x.duplicate)).map((i) => (
                              <li key={i.id} className="flex items-center gap-2 border-t border-line-soft px-3 py-1.5">
                                <span className={cx('truncate', i.status === 'rejeitado' && 'text-fg-3 line-through')}>{i.name}</span>
                                <span className="shrink-0 text-fg-4 tabular-nums">{cnpjLabel(i.cnpj)}</span>
                                {i.duplicate ? <Badge tone="amber" className="ml-auto">Já entregue</Badge> : i.status === 'rejeitado' ? <Badge tone="red" className="ml-auto">Rejeitada</Badge> : null}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </Section>
            ) : null}

            <section className="grid gap-2 border-t border-line-soft pt-5">
              <h3 className="text-[13px] font-semibold">Descrição</h3>
              <BlockEditor initial={task.description} onSave={(doc) => saveTaskDescription(task.id, doc)} placeholder="Descreva a tarefa. Digite @ para ligar a um cliente, página ou outra tarefa." />
            </section>

            {task.mentionedIn.length ? (
              <Section title="Mencionada em" count={task.mentionedIn.length}>
                <ul className="flex flex-wrap gap-1.5">
                  {task.mentionedIn.map((m) => (
                    <li key={`${m.type}${m.id}`}>
                      {m.type === 'pagina' ? (
                        <Link href={`/paginas/${m.id}`} className="mention">{m.label}</Link>
                      ) : (
                        <button type="button" onClick={() => open(m.id)} className="mention cursor-pointer">{m.label}</button>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <Section title="Atividade">
              <ol className="grid gap-2.5">
                {task.activity.map((a) =>
                  a.kind === 'comentario' ? (
                    <li key={a.id} className="flex gap-2.5">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#d8e3f0] text-[10px] font-semibold text-[#27415f]">{initials(a.who ?? '?')}</span>
                      <div className="min-w-0 flex-1 rounded-inner bg-sunken px-3 py-2 text-[13px]">
                        <div className="mb-0.5 text-[12px] text-fg-3">
                          <b className="font-semibold text-fg">{a.who}</b> · {relativeTime(a.at)}
                          {a.commentId ? <button type="button" onClick={() => run(() => deleteComment(a.commentId!), 'Comentário apagado')} className="ml-2 cursor-pointer text-fg-4 hover:text-bad hover:underline">Apagar</button> : null}
                        </div>
                        <p className="whitespace-pre-wrap">{a.text}</p>
                      </div>
                    </li>
                  ) : (
                    <li key={a.id} className="flex gap-2.5 pl-[7px] text-[12px] text-fg-3">
                      <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-fill ring-2 ring-surface" />
                      <span>
                        <b className="font-medium text-fg-2">{a.who ?? 'Sistema'}</b> {a.text} · {relativeTime(a.at)}
                      </span>
                    </li>
                  ),
                )}
              </ol>
              <form
                className="grid gap-2"
                onSubmit={onForm(() => {
                  const text = comment;
                  setComment('');
                  run(() => addComment(task.id, text));
                })}
              >
                <Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} placeholder="Comentar. Use @Nome para avisar alguém." />
                {comment.trim() ? (
                  <div className="flex justify-end">
                    <Button type="submit" size="sm">Comentar</Button>
                  </div>
                ) : null}
              </form>
            </Section>
          </div>
        )}
      </aside>
    </>
  );
}
