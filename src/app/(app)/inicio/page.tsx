import Link from 'next/link';

import { Badge, Card, PageHeader, StageCard } from '@/components/ui';
import { DueBadge } from '@/components/views/TaskViews';
import { canSeeMoney } from '@/lib/access';
import { HEALTH_LABEL, listAccounts } from '@/lib/accounts';
import { addDays, longDate, money, todayISO } from '@/lib/format';
import { getMe } from '@/lib/session';
import { listTasks, type TaskRow } from '@/lib/tasks';
import { HEALTH_TONE } from '@/lib/tones';

export const metadata = { title: 'Início' };

function Row({ task }: { task: TaskRow }) {
  return (
    <Link href={`/inicio?tarefa=${task.id}`} scroll={false} className="flex min-h-12 items-center gap-3 rounded-inner px-3 hover:bg-hover">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{task.title}</span>
        <span className="block truncate text-[12px] text-fg-3">{task.account ? `${task.account} · ` : ''}{task.service ?? task.project}{task.assignee ? ` · ${task.assignee}` : ''}</span>
      </span>
      {task.blocked ? <Badge tone="lilac">Bloqueada</Badge> : <DueBadge task={task} />}
    </Link>
  );
}

/**
 * Início: a fila do dia, na ordem em que se trabalha (Engagement), e a
 * carteira com a saúde explicada. Diretoria vê a equipe toda.
 */
export default async function InicioPage() {
  const me = await getMe();
  const team = me.role === 'diretoria';
  const [tasks, accounts] = await Promise.all([listTasks(me, team ? { open: true } : { assigneeId: me.id, open: true }), listAccounts(me)]);
  const today = todayISO();
  const week = addDays(today, 7);
  const late = tasks.filter((t) => !t.blocked && t.due && t.due < today);
  const now = tasks.filter((t) => !t.blocked && t.due === today);
  const blocked = tasks.filter((t) => t.blocked);
  const soon = tasks.filter((t) => !t.blocked && t.due && t.due > today && t.due <= week).sort((a, b) => a.due!.localeCompare(b.due!));
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }));
  const hello = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const attention = accounts.filter((a) => a.health !== 'boa');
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
      <div className="mx-auto grid w-full max-w-[1180px] gap-5 px-4 pt-2 pb-32 md:px-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid content-start gap-3">
          <h2 className="caps px-1">{team ? 'Fila da equipe' : 'Sua fila'}</h2>
          {stages.map((stage, i) => (
            <StageCard key={stage.title} index={i + 1} title={stage.title} count={stage.list.length} current={i === current}>
              {stage.list.length ? stage.list.slice(0, 8).map((t) => <Row key={t.id} task={t} />) : <p className="px-3 py-2.5 text-[13px] text-fg-3">{stage.empty}</p>}
              {stage.list.length > 8 ? <Link href="/tarefas" className="block px-3 py-2 text-[12.5px] text-fg-3 hover:text-fg">Ver mais {stage.list.length - 8}</Link> : null}
            </StageCard>
          ))}
        </div>
        <aside className="grid content-start gap-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-card bg-surface px-4 py-3 shadow-surface">
              <p className="text-[12px] text-fg-3">Clientes</p>
              <p className="font-display text-[26px] font-semibold tabular-nums">{accounts.length}</p>
              <p className="text-[11.5px] text-fg-4">{attention.length} pedem atenção</p>
            </div>
            {canSeeMoney(me) ? (
              <div className="rounded-card bg-surface px-4 py-3 shadow-surface">
                <p className="text-[12px] text-fg-3">Mensalidade</p>
                <p className="font-display text-[22px] leading-[39px] font-semibold tabular-nums">{money(accounts.reduce((s, a) => s + a.mrrCents, 0))}</p>
                <p className="text-[11.5px] text-fg-4">contratos ativos</p>
              </div>
            ) : null}
          </div>
          <Card title="Carteira" padded={false} actions={<Link href="/clientes" className="text-[12.5px] text-fg-3 hover:text-fg">Ver todos</Link>}>
            <ul className="p-1.5">
              {accounts.sort((a, b) => ({ risco: 0, atencao: 1, boa: 2 })[a.health] - ({ risco: 0, atencao: 1, boa: 2 })[b.health]).map((a) => (
                <li key={a.id}>
                  <Link href={`/clientes/${a.id}`} className="grid gap-0.5 rounded-inner px-3 py-2.5 hover:bg-hover">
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
