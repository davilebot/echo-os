import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';

import { savePage } from '@/app/(app)/task-actions';
import { cx } from '@/components/cx';
import { BlockEditor } from '@/components/editor/BlockEditor';
import { Icon, type IconName } from '@/components/icons';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui';
import { DueBadge, TaskViews } from '@/components/views/TaskViews';
import { canEditAccount, canSeeAccount, canSeeMoney } from '@/lib/access';
import { accountDetail, type AccountDetail } from '@/lib/account-detail';
import { HEALTH_LABEL, STATUS_LABEL, getAccount, type AccountSummary } from '@/lib/accounts';
import { HEALTH_TONE, STATUS_TONE } from '@/lib/tones';
import type { Me } from '@/lib/session';
import { cnpjLabel, daysBetween, longDate, money, plural, relativeTime, shortDate, todayISO } from '@/lib/format';
import { getMe } from '@/lib/session';
import { listTasks, taskOptions } from '@/lib/tasks';
import { RoutineTrack } from '@/components/routines/RoutineTrack';
import { db } from '@/db';
import { people as peopleTable, services as servicesTable } from '@/db/schema';
import { routineTracks } from '@/lib/routine-engine';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ClientActions, EditContractButton, EditInteractionButton, RenewContractButton } from '@/components/clients/ClientForms';
import { ContactsCard, EditCompanyButton, InlineListValue } from '@/components/clients/CompanyForms';
import { customLists, listOptions, type ListOption } from '@/lib/list-options';
import { canConfigure } from '@/lib/access';
import { healthSignals, taxonomyValues } from '@/db/schema';
import { AddService, EditItemButton, OwnerSelect, VolumeInput } from './ServiceControls';
import { IcpActions, type IcpDraftView } from '@/components/clients/IcpForms';
import { icpHistory, DIMENSIONS, type Criterion, type IcpVersion } from '@/lib/icp';


const TABS = [
  { key: 'visao', label: 'Visão geral' },
  { key: 'tarefas', label: 'Tarefas' },
  { key: 'servicos', label: 'Contrato e serviços' },
  { key: 'entregas', label: 'Entregas' },
  { key: 'icp', label: 'ICP' },
  { key: 'historico', label: 'Histórico' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const ROLE_LABEL: Record<string, string> = { decisor: 'Decisor', operacional: 'Operacional', financeiro: 'Financeiro', aprovador_icp: 'Aprova o ICP' };
const BILLING_LABEL: Record<string, string> = { mensal: 'por mês', contratacao: 'na contratação', volume: 'por volume', sessao: 'por sessão' };
const DIMENSION_LABEL: Record<string, string> = { segmento: 'Segmento', estado: 'Estado', regiao: 'Região', porte: 'Porte', cargo: 'Cargo', area: 'Área', senioridade: 'Senioridade' };
const CAUSE_ICON: Record<string, IconName> = { atraso: 'relogio', bloqueio: 'bloqueio', contrato: 'contrato', sinal: 'aviso' };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMe();
  const account = await getAccount(me, Number(id));
  return { title: account?.name ?? 'Cliente' };
}

function Prop({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[20px_120px_1fr] items-center gap-2 py-1.5 text-[13px]">
      <Icon name={icon} className="size-4 text-fg-4" />
      <span className="text-fg-3">{label}</span>
      <div className="min-w-0 truncate">{children}</div>
    </div>
  );
}

const CHANGE_LABEL: Record<string, string> = { reajuste: 'Reajuste', desconto: 'Desconto', aditivo: 'Aditivo', pausa: 'Pausa', retomada: 'Retomada', renovacao: 'Renovação', encerramento: 'Encerramento' };

export default async function ClientePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string }> }) {
  const [{ id: raw }, { aba }] = await Promise.all([params, searchParams]);
  const id = Number(raw);
  const me = await getMe();
  if (!id || !(await canSeeAccount(me, id))) notFound();
  const [summary, detail] = await Promise.all([getAccount(me, id), accountDetail(id)]);
  if (!summary || !detail) notFound();
  const tab: Tab = TABS.some((t) => t.key === aba) ? (aba as Tab) : 'visao';
  const money$ = canSeeMoney(me);
  const today = todayISO();
  const activeContract = detail.contracts.find((c) => c.status === 'ativo');
  const canEdit = await canEditAccount(me, id);
  const [companyOptions, companyCustom] = await Promise.all([listOptions(['segmento', 'porte', 'origem_conta'], [detail.org.segmentId ?? 0, detail.org.sizeId ?? 0, detail.account.originId ?? 0]), customLists('empresa', [detail.org.id])]);
  const company = {
    options: companyOptions as Record<'segmento' | 'porte' | 'origem_conta', ListOption[]>,
    custom: companyCustom,
  };
  const [taxRows, openSignals, team] = await Promise.all([
    db.select({ id: taxonomyValues.id, name: taxonomyValues.label, taxonomy: taxonomyValues.taxonomy }).from(taxonomyValues).where(and(sql`${taxonomyValues.taxonomy} in ('tipo_interacao','motivo_saude')`, eq(taxonomyValues.active, true))).orderBy(asc(taxonomyValues.position)),
    db.select({ id: healthSignals.id, level: healthSignals.level, reason: taxonomyValues.label, note: healthSignals.note }).from(healthSignals).innerJoin(taxonomyValues, eq(taxonomyValues.id, healthSignals.reasonId)).where(and(eq(healthSignals.accountId, id), isNull(healthSignals.resolvedAt))),
    canEdit ? db.select({ id: peopleTable.id, name: peopleTable.name }).from(peopleTable).where(and(eq(peopleTable.active, true), eq(peopleTable.kind, 'humano'))).orderBy(asc(peopleTable.name)) : [],
  ]);

  return (
    <>
      <PageHeader
        eyebrow={<Link href="/clientes" className="hover:text-fg">Clientes</Link>}
        title={
          <span className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-accent-soft font-display text-[18px] text-accent">{summary.name[0]}</span>
            {summary.name}
          </span>
        }
        actions={
          <>
            <Badge tone={STATUS_TONE[summary.status]} dot>{STATUS_LABEL[summary.status]}</Badge>
            <Badge tone={HEALTH_TONE[summary.health]}>Saúde: {HEALTH_LABEL[summary.health]}</Badge>
            <EditCompanyButton accountId={id} value={{ ...detail.org, originId: detail.account.originId, ownerId: detail.account.ownerId }} people={team} options={company.options} custom={company.custom.lists} chosen={company.custom.chosen[detail.org.id] ?? {}} canConfigure={canConfigure(me)} />
            <ClientActions accountId={id} types={taxRows.filter((t) => t.taxonomy === 'tipo_interacao')} reasons={taxRows.filter((t) => t.taxonomy === 'motivo_saude')} signals={openSignals} />
          </>
        }
      />

      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-8 px-5 pt-4 pb-36 md:px-12">
        {/* Propriedades: como no Notion, cada uma é um campo da base, não texto solto. */}
        <section className="grid gap-x-10 rounded-card bg-surface px-5 py-3 shadow-surface md:grid-cols-2">
          <div>
            <Prop icon="pessoas" label="Responsável">{summary.owner}</Prop>
            <Prop icon="espaco" label="Serviços">
              <span className="flex flex-wrap gap-1">
                {summary.services.length ? summary.services.map((s) => <Badge key={s.name} tone={s.phase === 'onboarding' ? 'blue' : 'gray'}>{s.name}{s.phase === 'onboarding' ? ' · onboarding' : ''}</Badge>) : <span className="text-fg-4">Nenhum ativo</span>}
              </span>
            </Prop>
            {money$ ? <Prop icon="dinheiro" label="Mensalidade">{money(summary.mrrCents)}</Prop> : null}
            <Prop icon="contrato" label="Contrato">
              {activeContract ? (
                <>
                  {activeContract.endOn ? <>até {shortDate(activeContract.endOn)} </> : 'sem data de fim '}
                  {activeContract.autoRenew ? <span className="text-fg-3">· renova sozinho</span> : activeContract.endOn ? <span className="text-bad">· sem renovação automática</span> : null}
                </>
              ) : (
                <span className="text-fg-4">Sem contrato ativo</span>
              )}
            </Prop>
          </div>
          <div>
            <Prop icon="empresa" label="CNPJ"><span className="tabular-nums">{cnpjLabel(detail.org.cnpj)}</span></Prop>
            <Prop icon="alvo" label="Segmento"><InlineListValue accountId={id} list="segmento" name="segmento" options={company.options.segmento} value={detail.org.segmentId} empty="Sem segmento" /></Prop>
            <Prop icon="pessoas" label="Porte"><InlineListValue accountId={id} list="porte" name="porte" options={company.options.porte} value={detail.org.sizeId} empty="Sem porte" /></Prop>
            <Prop icon="inicio" label="Cidade">{detail.org.city ? [detail.org.city, detail.org.uf].filter(Boolean).join(', ') : <span className="text-fg-4">Sem cidade</span>}</Prop>
            <Prop icon="link" label="Como chegou"><InlineListValue accountId={id} list="origem_conta" name="como chegou" options={company.options.origem_conta} value={detail.account.originId} empty="Sem origem" /></Prop>
            {company.custom.lists.map((l) => (
              <Prop key={l.key} icon="lista" label={l.name}><InlineListValue accountId={id} list={l.key} name={l.name} options={l.options} value={company.custom.chosen[detail.org.id]?.[l.key]} empty="Sem valor" /></Prop>
            ))}
            <Prop icon="conversas" label="Último contato">{summary.lastContactDays === null ? <span className="text-fg-4">Nunca</span> : summary.lastContactDays === 0 ? 'Hoje' : `Há ${plural(summary.lastContactDays, 'dia', 'dias')}`}</Prop>
          </div>
        </section>

        <SetupCard id={id} detail={detail} />

        <nav aria-label="Seções do cliente" className="-mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
          {TABS.map((t) => {
            const count = t.key === 'tarefas' ? summary.openTasks : t.key === 'entregas' ? detail.deliveries.length : t.key === 'servicos' ? detail.projects.filter((p) => p.contractItemId).length : t.key === 'historico' ? detail.interactions.length + detail.mentionedIn.length : null;
            return (
              <Link
                key={t.key}
                href={t.key === 'visao' ? `/clientes/${id}` : `/clientes/${id}?aba=${t.key}`}
                scroll={false}
                aria-current={tab === t.key ? 'page' : undefined}
                className={cx('flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium', tab === t.key ? 'bg-pri text-pri-fg' : 'text-fg-2 hover:bg-hover')}
              >
                {t.label}
                {count ? <span className={cx('text-[11.5px] tabular-nums', tab === t.key ? 'opacity-70' : 'text-fg-4')}>{count}</span> : null}
              </Link>
            );
          })}
        </nav>

        {tab === 'visao' ? <Overview id={id} summary={summary} detail={detail} me={me} /> : null}

        {tab === 'tarefas' ? (
          <Suspense>
            <TasksTab id={id} projectId={detail.projects.find((p) => p.space === 'Leads')?.id ?? detail.projects[0]?.id} />
          </Suspense>
        ) : null}

        {tab === 'entregas' ? (
          detail.deliveries.length ? (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Entregas" value={detail.deliveries.length} />
                <Stat label="Empresas entregues" value={detail.deliveredCompanies} hint="distintas, pelo CNPJ" />
                <Stat label="Repetidas" value={detail.repeatedCompanies} tone={detail.repeatedCompanies ? 'amber' : undefined} hint="mesma empresa em duas parciais" />
                <Stat label="Rejeitadas" value={detail.deliveries.reduce((s, d) => s + d.rejected, 0)} />
              </div>
              <Card padded={false}>
                <table className="w-full text-[13px]">
                  <thead className="text-left text-[12px] text-fg-3">
                    <tr className="border-b border-line-soft">
                      <th className="px-5 py-2.5 font-medium">Data</th>
                      <th className="px-3 py-2.5 font-medium">Tipo</th>
                      <th className="px-3 py-2.5 font-medium">Serviço</th>
                      <th className="px-3 py-2.5 text-right font-medium">Empresas</th>
                      <th className="px-3 py-2.5 font-medium">Revisão</th>
                      <th className="px-5 py-2.5 font-medium">Tarefa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.deliveries.map((d) => (
                      <tr key={d.id} className="border-b border-line-soft last:border-0 hover:bg-hover">
                        <td className="px-5 py-2.5 tabular-nums">{shortDate(d.on)}</td>
                        <td className="px-3 py-2.5">{d.type}</td>
                        <td className="px-3 py-2.5">{d.service}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{d.declared ?? d.count}</td>
                        <td className="px-3 py-2.5">{d.reviewed ? <Badge tone={d.rejected ? 'amber' : 'green'}>{d.rejected ? `${d.rejected} rejeitadas` : 'Aprovada'}</Badge> : <Badge>Aguardando</Badge>}</td>
                        <td className="px-5 py-2.5"><Link href={`?aba=entregas&tarefa=${d.taskId}`} scroll={false} className="hover:underline">{d.task}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          ) : (
            <EmptyState icon="envios" title="Nenhuma entrega ainda" description="Cada parcial entra aqui com as empresas pelo CNPJ. A repetição entre parciais é calculada sozinha." />
          )
        ) : null}

        {tab === 'servicos' ? (
          <Suspense>
            <ServicesTab id={id} detail={detail} money$={money$} today={today} me={me} />
          </Suspense>
        ) : null}


        {tab === 'icp' ? (
          <Suspense>
            <IcpTab id={id} contacts={detail.contacts.map((c) => ({ id: c.id, name: c.name }))} />
          </Suspense>
        ) : null}

        {tab === 'historico' ? (
          <div className="grid gap-6">
            <section className="grid gap-3">
              <h2 className="caps px-1">Interações</h2>
              <Interactions items={detail.interactions} types={taxRows.filter((t) => t.taxonomy === 'tipo_interacao')} />
            </section>
            <section className="grid gap-3">
              <h2 className="caps px-1">Conexões</h2>
              <Connections detail={detail} />
            </section>
          </div>
        ) : null}
      </div>
    </>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: 'amber' }) {
  return (
    <div className="rounded-card bg-surface px-4 py-3 shadow-surface">
      <p className="text-[12px] text-fg-3">{label}</p>
      <p className={cx('font-display text-[26px] font-semibold tracking-[-0.02em] tabular-nums', tone === 'amber' && 'text-warn')}>{value}</p>
      {hint ? <p className="text-[11.5px] text-fg-4">{hint}</p> : null}
    </div>
  );
}

async function TasksTab({ id, projectId }: { id: number; projectId?: number }) {
  const me = await getMe();
  const [rows, options] = await Promise.all([listTasks(me, { accountId: id }), taskOptions()]);
  return <TaskViews rows={rows} options={options} showAccount={false} projectId={projectId} storageKey={`conta:${id}`} />;
}

function Interactions({ items, types }: { items: AccountDetail['interactions']; types: Array<{ id: number; name: string }> }) {
  if (!items.length) return <EmptyState icon="conversas" title="Nenhuma interação" description="Reuniões, ligações e mensagens importantes ficam aqui, cada uma com ata e próximo passo." />;
  return (
    <ol className="grid gap-3">
      {items.map((i) => {
        const future = new Date(i.at).getTime() > Date.now();
        return (
          <li key={i.id} className="rounded-card bg-surface p-5 shadow-surface">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-fg-3">
              <Badge tone={future ? 'blue' : 'gray'}>{i.type}</Badge>
              <span>{future ? 'Agendada para ' : ''}{new Date(i.at).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}</span>
              {i.durationMin ? <span>· {i.durationMin} min</span> : null}
              <span className="ml-auto"><EditInteractionButton id={i.id} types={types} value={{ typeId: types.find((t) => t.name === i.type)?.id ?? types[0]?.id ?? 0, at: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(i.at)), title: i.title, summary: i.summary ?? '', nextStep: i.nextStep ?? '' }} /></span>
            </div>
            <p className="mt-1.5 text-[14.5px] font-semibold">{i.title}</p>
            {i.summary ? <p className="mt-1 text-[13px] text-fg-2">{i.summary}</p> : null}
            {i.nextStep ? <p className="mt-2 text-[13px]"><b className="font-semibold">Próximo passo:</b> {i.nextStep}</p> : null}
            {i.pageId ? <Link href={`/paginas/${i.pageId}`} className="mt-2 inline-flex items-center gap-1.5 text-[13px] text-accent hover:underline"><Icon name="pagina" className="size-4" /> Abrir a ata</Link> : null}
          </li>
        );
      })}
    </ol>
  );
}

async function Overview({ id, summary, detail, me }: { id: number; summary: AccountSummary; detail: AccountDetail; me: Me }) {
  const tasks = (await listTasks(me, { accountId: id, open: true })).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999')).slice(0, 6);
  const notes = detail.notes.find((p) => p.kind === 'nota') ?? null;
  const next = detail.interactions.filter((i) => new Date(i.at).getTime() > Date.now()).at(-1);
  const last = detail.interactions.find((i) => new Date(i.at).getTime() <= Date.now());
  // A agenda também conta as reuniões e contatos que vêm da rotina, não só as conversas registradas.
  const [meetings] = await Promise.all([
    db.execute<{ title: string; due: string | null; done: string | null }>(sql`
      (select t.title, t.due_on::text as due, null as done from tasks t join projects p on p.id = t.project_id join task_types y on y.id = t.type_id join statuses s on s.id = t.status_id
        where p.account_id = ${id} and y.icon = 'reuniao' and s.category not in ('concluido', 'cancelado') and t.due_on is not null order by t.due_on limit 1)
      union all
      (select t.title, null, t.completed_at::text from tasks t join projects p on p.id = t.project_id join task_types y on y.id = t.type_id
        where p.account_id = ${id} and y.icon in ('reuniao', 'conversas', 'pessoas') and t.completed_at is not null order by t.completed_at desc limit 1)`).then((r) => [...r]),
  ]);
  const nextTask = meetings.find((m) => m.due);
  const lastTask = meetings.find((m) => m.done);
  const useNextTask = nextTask && (!next || nextTask.due! < next.at.toISOString().slice(0, 10));
  const useLastTask = lastTask && (!last || new Date(lastTask.done!) > new Date(last.at));
  const a = detail.account;
  const [lists, contactLists] = await Promise.all([listOptions(['cargo'], detail.contacts.map((c) => c.titleId ?? 0)), customLists('contato', detail.contacts.map((c) => c.id))]);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid content-start gap-5">
        {summary.causes.length ? (
          <section className={cx('rounded-card px-5 py-4', summary.health === 'risco' ? 'bg-bad-soft' : 'bg-warn-soft')}>
            <h2 className="text-[13.5px] font-semibold">Por que a saúde está {summary.health === 'risco' ? 'em risco' : 'em atenção'}</h2>
            <ul className="mt-2 grid gap-1.5 text-[13px]">
              {summary.causes.map((c) => (
                <li key={c.label} className="flex items-center gap-2">
                  <Icon name={CAUSE_ICON[c.kind]} className="size-4 shrink-0 text-fg-3" />
                  {c.label}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <Card title="Próximas tarefas" padded={false} actions={<Link href={`/clientes/${id}?aba=tarefas`} className="text-[12.5px] text-fg-3 hover:text-fg">Ver quadro</Link>}>
          {tasks.length ? (
            <ul className="p-1.5">
              {tasks.map((t) => (
                <li key={t.id}>
                  <Link href={`/clientes/${id}?tarefa=${t.id}`} scroll={false} className="flex min-h-[60px] items-center gap-4 rounded-inner px-4 py-2 hover:bg-hover">
                    <span className={cx('size-2 shrink-0 rounded-full', t.blocked ? 'bg-lilac' : t.category === 'em_andamento' ? 'bg-blue-mark' : 'bg-fg-4')} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{t.title}</span>
                      <span className="block truncate text-[12px] text-fg-3">{t.service ?? t.project} · {t.assignee ?? 'Sem responsável'}</span>
                    </span>
                    {t.blocked ? <Badge tone="lilac">Bloqueada</Badge> : <DueBadge task={t} />}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-5 text-[13px] text-fg-3">Nada aberto para este cliente.</p>
          )}
        </Card>

        {notes ? (
          <Card title={notes.title} actions={<span className="text-[12px] text-fg-4">editado {relativeTime(notes.updatedAt)}</span>}>
            <BlockEditor initial={notes.content} onSave={savePage.bind(null, notes.id)} />
          </Card>
        ) : null}

      </div>

      <aside className="grid content-start gap-5">
        <Card title="Agenda">
          <div className="grid gap-3 text-[13px]">
            <div>
              <p className="text-[12px] text-fg-3">Próxima</p>
              {useNextTask ? <p className="font-medium">{nextTask.title} <span className="font-normal text-fg-3">· {shortDate(nextTask.due!)}</span></p> : next ? <p className="font-medium">{next.title} <span className="font-normal text-fg-3">· {shortDate(String(next.at.toISOString()).slice(0, 10))}</span></p> : <p className="text-fg-4">Nada marcado</p>}
            </div>
            <div>
              <p className="text-[12px] text-fg-3">Última</p>
              {useLastTask ? (
                <p className="font-medium">{lastTask.title} <span className="font-normal text-fg-3">· {relativeTime(new Date(lastTask.done!))}</span></p>
              ) : last ? (
                <>
                  <p className="font-medium">{last.title} <span className="font-normal text-fg-3">· {relativeTime(last.at)}</span></p>
                  {last.nextStep ? <p className="mt-0.5 text-fg-2">Próximo passo: {last.nextStep}</p> : null}
                </>
              ) : (
                <p className="text-fg-4">Nenhuma</p>
              )}
            </div>
          </div>
        </Card>

        <Card title="Serviços" padded={false} actions={<Link href={`/clientes/${id}?aba=servicos`} className="text-[12.5px] text-fg-3 hover:text-fg">Rotinas</Link>}>
          <ul className="p-1.5">
            {detail.projects.filter((p) => p.status === 'ativo').map((p) => (
              <li key={p.id}>
                <Link href={`/projetos/${p.id}`} className="flex min-h-11 items-center gap-3 rounded-inner px-3 hover:bg-hover">
                  <Icon name="espaco" className="size-4 text-fg-3" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{p.name}</span>
                    <span className="block text-[12px] text-fg-3">{p.owner ?? 'Sem responsável'} · {p.total ? `${p.open} abertas de ${p.total}` : 'serviço sem rotina, as tarefas entram à mão'}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Pessoas do cliente" padded={false}>
          <ContactsCard accountId={id} contacts={detail.contacts} cargos={lists.cargo} custom={contactLists.lists} chosen={contactLists.chosen} canConfigure={canConfigure(me)} roleLabel={ROLE_LABEL} />
        </Card>

        {detail.mentionedIn.length ? (
          <Card title="Mencionado em">
            <div className="flex flex-wrap gap-1.5">
              {detail.mentionedIn.map((m) => (
                <Link key={`${m.type}${m.id}`} href={m.type === 'pagina' ? `/paginas/${m.id}` : `/clientes/${id}?tarefa=${m.id}`} scroll={false} className="mention">
                  {m.label}
                </Link>
              ))}
            </div>
          </Card>
        ) : null}
      </aside>
    </div>
  );
}

function Connections({ detail }: { detail: AccountDetail }) {
  const id = detail.account.id;
  const groups = [
    { title: 'Páginas que mencionam', items: detail.mentionedIn.filter((m) => m.type === 'pagina').map((m) => ({ key: `p${m.id}`, href: `/paginas/${m.id}`, label: m.label, icon: 'pagina' as const })) },
    { title: 'Tarefas que mencionam', items: detail.mentionedIn.filter((m) => m.type === 'tarefa').map((m) => ({ key: `t${m.id}`, href: `/clientes/${id}?aba=conexoes&tarefa=${m.id}`, label: m.label, icon: 'tarefa' as const })) },
    { title: 'Páginas do cliente', items: detail.notes.map((p) => ({ key: `n${p.id}`, href: `/paginas/${p.id}`, label: p.title, icon: 'nota' as const })) },
    { title: 'Projetos', items: detail.projects.map((p) => ({ key: `j${p.id}`, href: `/projetos/${p.id}`, label: p.name, icon: 'espaco' as const })) },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map((g) => (
        <Card key={g.title} title={g.title} padded={false}>
          {g.items.length ? (
            <ul className="p-1.5">
              {g.items.map((item) => (
                <li key={item.key}>
                  <Link href={item.href} scroll={false} className="flex min-h-10 items-center gap-2.5 rounded-inner px-3 text-[13.5px] hover:bg-hover">
                    <Icon name={item.icon} className="size-4 text-fg-3" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-5 text-[13px] text-fg-3">Nada por aqui ainda.</p>
          )}
        </Card>
      ))}
    </div>
  );
}

async function ServicesTab({ id, detail, money$, today, me }: { id: number; detail: AccountDetail; money$: boolean; today: string; me: Me }) {
  const [options, catalog, { motivo_encerramento: closeReasons }] = await Promise.all([
    taskOptions(),
    db.select({ id: servicesTable.id, name: servicesTable.name, billing: servicesTable.billingDefault, routines: sql<number>`(select count(*) from project_templates r where r.service_id = "services"."id")::int` }).from(servicesTable).where(sql`${servicesTable.active}`).orderBy(asc(servicesTable.name)),
    listOptions(['motivo_encerramento']),
  ]);
  const people = options.people;
  const items = detail.contracts.flatMap((c) => c.items.map((i) => ({ ...i, contract: c })));
  // Serviço tirado do contrato (fim antes do início) some da ficha junto com a rotina dele.
  const removed = new Set(items.filter((i) => i.endOn && i.endOn < i.startOn).map((i) => i.id));
  const tracks = await Promise.all(detail.projects.filter((p) => p.contractItemId && !removed.has(p.contractItemId)).map(async (p) => ({ project: p, tracks: await routineTracks(db, p.id) })));
  return (
    <div className="grid gap-5">
      {detail.contracts.length ? null : <EmptyState icon="contrato" title="Sem contrato" description="Este cliente ainda não tem contrato. Ele nasce junto com o cliente, em Novo cliente." />}
      {detail.contracts.map((c) => {
        const monthly = c.items.filter((i) => i.billing === 'mensal' && (!i.endOn || (i.endOn >= today && i.endOn >= i.startOn))).reduce((sum, i) => sum + i.amountCents, 0);
        const canEdit = me.role === 'diretoria' || detail.account.ownerId === me.id;
        // Upsell só oferece o que o contrato ainda não tem.
        const addable = catalog.filter((sv) => !c.items.some((i) => i.service === sv.name && (!i.endOn || i.endOn >= today)));
        return (
          <Card
            key={c.id}
            title={<span className="flex items-center gap-3">Contrato<Badge tone={c.status === 'ativo' ? 'green' : c.status === 'pausado' ? 'amber' : 'gray'} dot>{c.status === 'ativo' ? 'Ativo' : c.status === 'pausado' ? 'Pausado' : c.status === 'encerrado' ? 'Encerrado' : 'Rascunho'}</Badge></span>}
            actions={canEdit ? <div className="flex gap-2">{c.endOn && c.status === 'ativo' && daysBetween(today, c.endOn) <= 60 ? <RenewContractButton contractId={c.id} endOn={c.endOn} /> : null}<EditContractButton contractId={c.id} status={c.status} closeReasons={closeReasons} value={{ startOn: c.startOn, endOn: c.endOn, autoRenew: c.autoRenew, billingDay: c.billingDay, loyaltyMonths: c.loyaltyMonths, adjustIndex: c.adjustIndex, adjustMonth: c.adjustMonth, documentUrl: c.documentUrl }} /></div> : null}
            footer={
              money$ && c.status === 'ativo' ? (
                <span>
                  O mês de cada serviço conta da data em que ele começou (começou dia 15, vai de 15 a 14). A cobrança vence {c.billingDay ? `no dia ${c.billingDay} que cai dentro desse mês` : 'no primeiro dia desse mês, até você definir o dia de cobrança'} e aparece no{' '}
                  <Link href="/financeiro/receber" className="font-medium text-accent hover:underline">Financeiro</Link>.
                </span>
              ) : c.status === 'pausado' ? 'Pausado: não gera cobrança nem conta na mensalidade enquanto estiver assim.' : null
            }
          >
            <h3 className="mb-3 text-[13px] font-semibold">Serviços e valores</h3>
            {c.items.length ? (
              <ul className="grid gap-2 text-[13.5px]">
                {c.items.filter((i) => !i.endOn || i.endOn >= i.startOn).map((i) => (
                  <li key={i.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-inner bg-sunken px-4 py-3">
                    <b className="min-w-0 flex-1 font-medium">{i.service}</b>
                    <span className="text-fg-3">desde {shortDate(i.startOn)}{i.endOn ? ` até ${shortDate(i.endOn)}` : ''}</span>
                    {money$ ? <span className="tabular-nums">{money(i.amountCents)} <span className="text-fg-3">{BILLING_LABEL[i.billing]}</span></span> : null}
                    {i.unit ? <VolumeInput itemId={i.id} volume={i.volume} unit={i.unit} /> : null}
                    {canEdit && money$ && c.status === 'ativo' ? <EditItemButton itemId={i.id} service={i.service} amountCents={i.amountCents} startOn={i.startOn} endOn={i.endOn} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-inner bg-sunken px-4 py-3 text-[13.5px] text-fg-3">Nenhum serviço no contrato ainda. Sem serviço, o contrato não gera cobrança nem rotina.</p>
            )}
            {money$ ? (
              <p className="mt-3 flex items-baseline justify-between gap-4 px-4 text-[13.5px]">
                <span className="text-fg-3">Total por mês</span>
                <b className="font-display text-[19px] font-semibold tabular-nums">{money(monthly)}</b>
              </p>
            ) : null}
            {canEdit && c.status === 'ativo' && addable.length ? <div className="mt-4"><AddService accountId={id} ownerId={detail.account.ownerId} services={addable} people={people} /></div> : null}
            <h3 className="mt-8 mb-1 text-[13px] font-semibold">Condições</h3>
            <div className="grid gap-x-10 md:grid-cols-2">
              <div>
                <Prop icon="calendario" label="Vigência">{c.endOn ? `${shortDate(c.startOn)} até ${shortDate(c.endOn)}` : `desde ${shortDate(c.startOn)}, sem data de fim`}</Prop>
                <Prop icon="setas" label="Renovação">{c.autoRenew ? 'Automática' : 'Manual'}</Prop>
                <Prop icon="relogio" label="Fidelidade">{c.loyaltyMonths ? `${c.loyaltyMonths} meses` : 'Sem fidelidade'}</Prop>
              </div>
              <div>
                <Prop icon="calendario" label="Dia de cobrança">{c.billingDay ? `Dia ${c.billingDay}` : <span className="text-fg-4">Não definido</span>}</Prop>
                <Prop icon="dinheiro" label="Reajuste">{c.adjustIndex && c.adjustIndex !== 'nenhum' ? `${c.adjustIndex === 'fixo' ? 'Fixo' : c.adjustIndex}${c.adjustMonth ? `, em ${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][c.adjustMonth - 1]}` : ''}` : c.adjustIndex === 'nenhum' ? 'Sem reajuste' : <span className="text-fg-4">Não definido</span>}</Prop>
                <Prop icon="pagina" label="Documento">{c.documentUrl ? <a href={c.documentUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">Abrir contrato</a> : <span className="text-fg-4">Sem link</span>}</Prop>
                {c.endOn && c.status === 'ativo' ? <Prop icon="aviso" label="Termina em">{plural(daysBetween(today, c.endOn), 'dia', 'dias')}</Prop> : null}
              </div>
            </div>
            {c.changes.length ? (
              <>
                <h3 className="mt-6 mb-3 text-[13px] font-semibold">Histórico do contrato</h3>
                <ul className="grid gap-2 text-[13px]">
                  {c.changes.map((ch) => (
                    <li key={ch.id} className="flex flex-wrap gap-3">
                      <span className="w-20 text-fg-3 tabular-nums">{shortDate(ch.on)}</span>
                      <b className="font-medium">{CHANGE_LABEL[ch.kind] ?? ch.kind}</b>
                      {money$ && ch.before !== null ? <span className="tabular-nums">{money(ch.before)} para {money(ch.after)}</span> : null}
                      {ch.note ? <span className="text-fg-3">{ch.note}</span> : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </Card>
        );
      })}
      {items.length ? <h2 className="mt-4 px-1 font-display text-[19px] font-semibold tracking-[-0.02em]">Rotinas de cada serviço</h2> : null}
      {items.filter((i) => !removed.has(i.id)).map((i) => {
        const pj = tracks.find((t) => t.project.contractItemId === i.id);
        return (
          <section key={i.id} className="overflow-hidden rounded-card bg-surface shadow-surface">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft px-5 py-3">
              <b className="text-[14.5px] font-semibold">{i.service}</b>
              <Badge tone={i.phase === 'onboarding' ? 'blue' : i.phase === 'ongoing' ? 'green' : 'gray'}>{i.phase === 'onboarding' ? 'Onboarding' : i.phase === 'ongoing' ? 'Operação' : i.phase}</Badge>
              {money$ ? <span className="text-[13px] tabular-nums text-fg-2">{money(i.amountCents)} <span className="text-fg-3">{BILLING_LABEL[i.billing]}</span></span> : null}
              {pj ? (
                <span className="ml-auto flex items-center gap-1 text-[12.5px] text-fg-3">
                  Quem cuida
                  <OwnerSelect projectId={pj.project.id} ownerId={pj.project.ownerId} people={people} />
                </span>
              ) : null}
            </header>
            {pj && pj.tracks.length ? (
              <div className={cx('grid gap-6 p-5', pj.tracks.length > 1 && 'lg:grid-cols-2')}>
                {pj.tracks.map((t) => <RoutineTrack key={t.id} track={t} href={(taskId) => `/clientes/${id}?aba=servicos&tarefa=${taskId}`} />)}
              </div>
            ) : (
              <p className="px-5 py-4 text-[13px] text-fg-3">Este serviço não tem rotina cadastrada.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

const OPERATOR_LABEL: Record<string, string> = { incluir: 'Buscar', excluir: 'Excluir', obrigatorio: 'Obrigatório' };
const ICP_STATUS: Record<string, { label: string; tone: 'green' | 'gray' | 'amber' }> = { vigente: { label: 'Vigente', tone: 'green' }, rascunho: { label: 'Rascunho', tone: 'amber' }, substituida: { label: 'Substituída', tone: 'gray' } };

function CriteriaView({ criteria }: { criteria: Criterion[] }) {
  if (!criteria.length) return <p className="text-[13px] text-fg-4">Nenhum critério ainda.</p>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {Object.entries(DIMENSION_LABEL).map(([dim, label]) => {
        const list = criteria.filter((c) => c.dimension === dim);
        if (!list.length) return null;
        return (
          <div key={dim}>
            <h3 className="mb-1.5 text-[12px] font-medium text-fg-3">{label}</h3>
            <div className="flex flex-wrap gap-1">
              {list.map((c) => <Badge key={c.operator + c.value} tone={c.operator === 'excluir' ? 'red' : c.operator === 'obrigatorio' ? 'brand' : 'gray'}>{c.operator === 'excluir' ? 'Sem ' : c.operator === 'obrigatorio' ? 'Precisa: ' : ''}{c.value}</Badge>)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function VersionCard({ v, contacts }: { v: IcpVersion; contacts: Array<{ id: number; name: string }> }) {
  const status = ICP_STATUS[v.status];
  const approver = contacts.find((c) => c.id === v.approvedByContactId)?.name ?? 'cliente';
  return (
    <Card
      title={`ICP versão ${v.number}`}
      actions={<Badge tone={status.tone} dot>{status.label}</Badge>}
      footer={v.approvedOn ? `Aprovado por ${approver} em ${longDate(v.approvedOn)}, valendo desde ${longDate(v.effectiveOn!)}.` : 'Ainda não aprovado pelo cliente.'}
    >
      {v.reason ? <p className="mb-4 text-[13px] text-fg-3">Motivo: {v.reason}</p> : null}
      <CriteriaView criteria={v.criteria} />
      {v.examples.length ? (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {(['entra', 'fica_fora'] as const).map((verdict) => {
            const list = v.examples.filter((e) => e.verdict === verdict);
            if (!list.length) return null;
            return (
              <div key={verdict}>
                <h3 className="mb-1.5 text-[12px] font-medium text-fg-3">{verdict === 'entra' ? 'Exemplos que entram' : 'Exemplos que ficam fora'}</h3>
                <ul className="grid gap-1 text-[13px]">
                  {list.map((e) => <li key={e.name}><b className="font-medium">{e.name}</b>{e.reason ? <span className="text-fg-3">. {e.reason}</span> : null}</li>)}
                </ul>
              </div>
            );
          })}
        </div>
      ) : null}
      {v.contactsPerCompany ? <p className="mt-4 text-[13px]">Até <b>{v.contactsPerCompany}</b> contatos por empresa.</p> : null}
      {v.grayArea ? (
        <div className="mt-4 rounded-inner bg-warn-soft px-4 py-3 text-[13px]">
          <b className="font-semibold">Zona cinzenta:</b> {v.grayArea}
        </div>
      ) : null}
      {v.evidenceUrl ? <a href={v.evidenceUrl} target="_blank" rel="noreferrer" className="mt-4 inline-block text-[13px] text-accent hover:underline">Ver a evidência da aprovação</a> : null}
    </Card>
  );
}

function Changes({ changes }: { changes: NonNullable<IcpVersion['changes']> }) {
  const line = (c: Criterion) => `${DIMENSION_LABEL[c.dimension]} · ${OPERATOR_LABEL[c.operator]}: ${c.value}`;
  if (!changes.added.length && !changes.removed.length) return <span className="text-fg-4">Critérios iguais aos da versão anterior.</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {changes.added.map((c) => <Badge key={`+${line(c)}`} tone="green">+ {line(c)}</Badge>)}
      {changes.removed.map((c) => <Badge key={`-${line(c)}`} tone="red">− {line(c)}</Badge>)}
    </span>
  );
}

async function IcpTab({ id, contacts }: { id: number; contacts: Array<{ id: number; name: string }> }) {
  const [history, values] = await Promise.all([
    icpHistory(id),
    db.select({ taxonomy: taxonomyValues.taxonomy, label: taxonomyValues.label }).from(taxonomyValues).where(and(inArray(taxonomyValues.taxonomy, DIMENSIONS), eq(taxonomyValues.active, true))).orderBy(asc(taxonomyValues.label)),
  ]);
  const draft = history.find((v) => v.status === 'rascunho') ?? null;
  const current = history.find((v) => v.status === 'vigente') ?? null;
  const older = history.filter((v) => v.status === 'substituida');
  const suggestions: Record<string, string[]> = {};
  for (const v of values) (suggestions[v.taxonomy] ??= []).push(v.label);
  const draftView: IcpDraftView | null = draft ? { id: draft.id, reason: draft.reason, grayArea: draft.grayArea, contactsPerCompany: draft.contactsPerCompany, criteria: draft.criteria, examples: draft.examples } : null;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <IcpActions accountId={id} hasCurrent={Boolean(current)} draft={draftView} contacts={contacts} suggestions={suggestions} />
      </div>
      {draft ? (
        <>
          <VersionCard v={draft} contacts={contacts} />
          {draft.changes ? <div className="px-1 text-[13px]"><Changes changes={draft.changes} /></div> : null}
        </>
      ) : null}
      {current ? <VersionCard v={current} contacts={contacts} /> : null}
      {!draft && !current ? <EmptyState icon="alvo" title="Sem ICP" description="O ICP é estruturado por segmento, região, porte e cargo, com versão e aprovação do cliente." /> : null}
      {older.length || (current?.changes && current.number > 1) ? (
        <Card title="Histórico de versões">
          <ul className="grid gap-3 text-[13px]">
            {[current, ...older].filter((v): v is IcpVersion => Boolean(v)).map((v) => (
              <li key={v.id} className="grid gap-1">
                <span><b className="font-medium">Versão {v.number}</b> <span className="text-fg-3">· {ICP_STATUS[v.status].label}{v.effectiveOn ? `, desde ${shortDate(v.effectiveOn)}` : ''}{v.reason ? `. ${v.reason}` : ''}</span></span>
                {v.changes ? <Changes changes={v.changes} /> : <span className="text-fg-4">Primeira versão.</span>}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

/** O que falta para o cliente rodar sozinho. Some quando tudo está preenchido. */
function SetupCard({ id, detail }: { id: number; detail: AccountDetail }) {
  const active = detail.contracts.filter((c) => c.status === 'ativo');
  const steps = [
    ...active.flatMap((c) => c.items.filter((i) => i.unit && !i.volume && !(i.endOn && i.endOn < i.startOn)).map((i) => ({ key: `v${i.id}`, label: `Definir quantas ${i.unit} o ${i.short} entrega por ciclo`, href: `/clientes/${id}?aba=servicos` }))),
    ...active.filter((c) => !c.billingDay).map((c) => ({ key: `d${c.id}`, label: 'Definir o dia de cobrança do contrato', href: `/clientes/${id}?aba=servicos` })),
    ...(detail.contacts.length ? [] : [{ key: 'p', label: 'Adicionar as pessoas do cliente (quem decide, quem aprova o ICP)', href: `/clientes/${id}` }]),
  ];
  if (!steps.length) return null;
  return (
    <section className="rounded-card bg-accent-soft px-5 py-4">
      <h2 className="text-[13.5px] font-semibold">Para começar</h2>
      <ul className="mt-2 grid gap-1.5 text-[13px]">
        {steps.map((st) => (
          <li key={st.key}>
            <Link href={st.href} scroll={false} className="inline-flex items-center gap-2 hover:underline">
              <span className="size-1.5 rounded-full bg-accent" />
              {st.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
