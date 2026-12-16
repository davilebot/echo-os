import { desc, eq } from 'drizzle-orm';
import Link from 'next/link';

import { markRead } from '@/app/(app)/task-actions';
import { cx } from '@/components/cx';
import { Icon, type IconName } from '@/components/icons';
import { Badge, Card, PageHeader, StageCard } from '@/components/ui';
import { DueBadge } from '@/components/views/TaskViews';
import { FilterBar } from '@/components/FilterBar';
import { canSeeMoney, filterablePeople } from '@/lib/access';
import { HEALTH_LABEL, listAccounts } from '@/lib/accounts';
import { addDays, longDate, money, relativeTime, todayISO } from '@/lib/format';
import { db } from '@/db';
import { notifications } from '@/db/schema';
import { getMe } from '@/lib/session';
import { listTasks, type TaskRow } from '@/lib/tasks';
import { HEALTH_TONE } from '@/lib/tones';
import { revenueAtRisk } from '@/lib/metrics';

export const metadata = { title: 'Início' };

const EVENT_ICON: Record<string, IconName> = { mencao: 'conversas', atribuicao: 'tarefa', bloqueio_resolvido: 'bloqueio', prazo: 'relogio', comentario: 'nota' };

function noteHref(type: string, id: number) {
  if (type === 'tarefa') return `/inicio?tarefa=${id}`;
  if (type === 'conta') return `/clientes/${id}`;
  if (type === 'pagina') return `/paginas/${id}`;
  if (type === 'contrato') return '/clientes#aprovar';
  return '/inicio';
}

function Row({ task }: { task: TaskRow }) {
  return (
    <Link href={`/inicio?tarefa=${task.id}`} scroll={false} className="flex min-h-[60px] flex-col items-start gap-2 rounded-inner px-4 py-3 hover:bg-hover sm:flex-row sm:items-center sm:gap-4 sm:py-2">
      <span className="w-full min-w-0 flex-1">
        <span className="block text-[14px] font-medium sm:truncate">{task.title}</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-fg-3">{task.account ? `${task.account} · ` : ''}{task.service ?? task.project}{task.assignee ? ` · ${task.assignee}` : ''}</span>
      </span>
      {task.blocked ? <Badge tone="lilac">Bloqueada</Badge> : <DueBadge task={task} />}
    </Link>
  );
}

/**
 * Início: a fila do dia, na ordem em que se trabalha (Engagement), e a
 * carteira com a saúde explicada. Diretoria vê a equipe toda.
 */
export default async function InicioPage({ searchParams }: { searchParams: Promise<{ pessoa?: string; cliente?: string }> }) {
  const me = await getMe();
  const board = me.role === 'diretoria';
  const { pessoa, cliente } = await searchParams;
  const [allTasks, allAccounts, notes, crew] = await Promise.all([
    listTasks(me, { open: true }),
    listAccounts(me),
    db.select().from(notifications).where(eq(notifications.personId, me.id)).orderBy(desc(notifications.createdAt)).limit(5),
    filterablePeople(me),
  ]);
  // Sem escolha: a diretoria vê a equipe toda e os demais a própria fila, como antes.
  const person = crew.find((p) => String(p.id) === pessoa);
  const ownTeam = !board && pessoa === 'equipe' && crew.length > 1;
  const who = person ? [person.id] : ownTeam ? crew.map((p) => p.id) : board ? null : [me.id];
  const account = allAccounts.find((a) => String(a.id) === cliente);
  const tasks = allTasks.filter((t) => (!who || (t.assigneeId !== null && who.includes(t.assigneeId))) && (!account || t.accountId === account.id));
  const accounts = allAccounts.filter((a) => (!account || a.id === account.id) && (!person || a.ownerId === person.id));
  const queueTitle = person ? (person.id === me.id ? 'Sua fila' : `Fila de ${person.name.split(' ')[0]}`) : ownTeam ? 'Fila da sua equipe' : board ? 'Fila da equipe' : 'Sua fila';
  const unread = notes.filter((n) => !n.readAt).length;
  const today = todayISO();
  const week = addDays(today, 7);
  const late = tasks.filter((t) => !t.blocked && t.due && t.due < today);
  const now = tasks.filter((t) => !t.blocked && t.due === today);
  const blocked = tasks.filter((t) => t.blocked);
  const soon = tasks.filter((t) => !t.blocked && t.due && t.due > today && t.due <= week).sort((a, b) => a.due!.localeCompare(b.due!));
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }));
  const hello = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const attention = accounts.filter((a) => a.health !== 'boa');
  const risk = revenueAtRisk(accounts);
  const stages = [
    { title: 'Atrasadas', list: late, empty: 'Nada atrasado.' },
    { title: 'Para hoje', list: now, empty: 'Nada vence hoje.' },
    { title: 'Bloqueadas', list: blocked, empty: 'Nenhum bloqueio aberto.' },
    { title: 'Próximos 7 dias', list: soon, empty: 'Semana livre.' },
  ];
  const current = stages.findIndex((s) => s.list.length);

  return (
    <>
      <PageHeader eyebrow={longDate(today)} title={`${hello}, ${me.name.split(' ')[0]}`} />
      <div className="mx-auto grid w-full max-w-[1180px] gap-8 px-5 pt-4 pb-36 md:px-12 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid content-start gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <h2 className="caps">{queueTitle}</h2>
            <FilterBar
              filters={[
                ...(crew.length > 1 ? [{ name: 'pessoa', label: board ? 'Toda a equipe' : 'Só eu', options: [...(board ? [] : [{ value: 'equipe', label: 'Minha equipe' }]), ...crew.filter((p) => board || p.id !== me.id).map((p) => ({ value: String(p.id), label: p.name }))] }] : []),
                ...(allAccounts.length > 1 ? [{ name: 'cliente', label: 'Todos os clientes', options: allAccounts.map((a) => ({ value: String(a.id), label: a.name })).sort((a, b) => a.label.localeCompare(b.label)) }] : []),
              ]}
            />
          </div>
          {stages.map((stage, i) => (
            <StageCard key={stage.title} index={i + 1} title={stage.title} count={stage.list.length} current={i === current}>
              {stage.list.length ? stage.list.slice(0, 8).map((t) => <Row key={t.id} task={t} />) : <p className="px-3 py-2.5 text-[13px] text-fg-3">{stage.empty}</p>}
              {stage.list.length > 8 ? <Link href="/tarefas" className="block px-3 py-2 text-[12.5px] text-fg-3 hover:text-fg">Ver mais {stage.list.length - 8}</Link> : null}
            </StageCard>
          ))}
        </div>
        <aside className="grid content-start gap-8">
          <Card
            title={unread ? `Avisos · ${unread} ${unread === 1 ? 'novo' : 'novos'}` : 'Avisos'}
            padded={false}
            actions={unread ? <form action={async () => { 'use server'; await markRead(); }}><button type="submit" className="cursor-pointer text-[12.5px] text-fg-3 hover:text-fg">Marcar como lidos</button></form> : null}
          >
            {notes.length ? (
              <ul className="p-2">
                {notes.map((n) => (
                  <li key={n.id}>
                    <Link href={noteHref(n.entityType, n.entityId)} scroll={false} className="flex items-start gap-3 rounded-inner px-3 py-3 hover:bg-hover">
                      <Icon name={EVENT_ICON[n.event] ?? 'sino'} className={cx('mt-0.5 size-4 shrink-0', n.readAt ? 'text-fg-4' : 'text-accent')} />
                      <span className="min-w-0 flex-1">
                        <span className={cx('block text-[13.5px] leading-snug', n.readAt ? 'text-fg-3' : 'font-medium')}>{n.title}</span>
                        <span className="mt-0.5 block text-[12px] text-fg-4">{relativeTime(n.createdAt)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-6 py-5 text-[13px] text-fg-3">Quando alguém te mencionar ou te passar uma tarefa, aparece aqui.</p>
            )}
          </Card>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-card bg-surface px-5 py-4 shadow-surface">
              <p className="text-[12px] text-fg-3">Clientes</p>
              <p className="font-display text-[26px] font-semibold tabular-nums">{accounts.length}</p>
              <p className="text-[11.5px] text-fg-4">{attention.length} pedem atenção</p>
            </div>
            {canSeeMoney(me) ? (
              <div className="rounded-card bg-surface px-5 py-4 shadow-surface">
                <p className="text-[12px] text-fg-3">Mensalidade</p>
                <p className="font-display text-[22px] leading-[39px] font-semibold tabular-nums">{money(accounts.reduce((s, a) => s + a.mrrCents, 0))}</p>
                <p className="text-[11.5px] text-fg-4">contratos ativos</p>
              </div>
            ) : null}
          </div>
          {canSeeMoney(me) ? (
            <section aria-label="Receita em risco" className="rounded-card bg-surface shadow-surface">
              <div className="px-6 pt-6 pb-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Receita em risco</h2>
                  <Link href="/metricas" className="text-[12.5px] text-fg-3 hover:text-fg">Métricas</Link>
                </div>
                <p className={cx('mt-3 font-display text-[30px] leading-none font-semibold tabular-nums', risk.riskCents ? 'text-bad' : 'text-fg')}>{money(risk.riskCents)}</p>
                <p className="mt-2 text-[12.5px] text-fg-3">
                  {risk.riskCents ? `${Math.round(risk.share * 100)}% da mensalidade, em ${risk.risk.length} ${risk.risk.length === 1 ? 'cliente' : 'clientes'}` : 'Nenhum cliente em risco agora'}
                  {risk.watchCents ? ` · mais ${money(risk.watchCents)} em atenção` : ''}
                </p>
              </div>
              {risk.risk.length ? (
                <ul className="border-t border-line-soft p-2">
                  {risk.risk.map((a) => (
                    <li key={a.id}>
                      <Link href={`/clientes/${a.id}`} className="grid gap-1 rounded-inner px-4 py-3 hover:bg-hover">
                        <span className="flex items-center gap-3">
                          <b className="min-w-0 flex-1 truncate text-[14px] font-semibold">{a.name}</b>
                          <span className="text-[13px] font-medium text-bad tabular-nums">{money(a.mrrCents)}</span>
                        </span>
                        <span className="truncate text-[12.5px] text-fg-3">{a.causes[0]?.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
          <Card title="Carteira" padded={false} actions={<Link href="/clientes" className="text-[12.5px] text-fg-3 hover:text-fg">Ver todos</Link>}>
            <ul className="p-2">
              {accounts.sort((a, b) => ({ risco: 0, atencao: 1, boa: 2 })[a.health] - ({ risco: 0, atencao: 1, boa: 2 })[b.health]).map((a) => (
                <li key={a.id}>
                  <Link href={`/clientes/${a.id}`} className="grid gap-1 rounded-inner px-4 py-3 hover:bg-hover">
                    <span className="flex items-center gap-2">
                      <b className="truncate text-[13.5px] font-semibold">{a.name}</b>
                      <Badge tone={HEALTH_TONE[a.health]} className="ml-auto">{HEALTH_LABEL[a.health]}</Badge>
                    </span>
                    <span className="truncate text-[12px] text-fg-3">{a.causes[0]?.label ?? `${a.services.map((s) => s.name).join(', ')} · ${a.owner}`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>
    </>
  );
}
