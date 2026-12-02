import Link from 'next/link';

import { cx } from '@/components/cx';
import { Badge, Card, PageHeader } from '@/components/ui';
import { canSeeMoney } from '@/lib/access';
import { HEALTH_LABEL } from '@/lib/accounts';
import { money, shortDate } from '@/lib/format';
import { metricsBoard } from '@/lib/metrics';
import { getMe } from '@/lib/session';
import { HEALTH_TONE } from '@/lib/tones';

export const metadata = { title: 'Métricas' };

const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'bad' | 'warn' }) {
  return (
    <div className="rounded-card bg-surface px-6 py-5 shadow-surface">
      <p className="text-[12.5px] text-fg-3">{label}</p>
      <p className={cx('mt-2 font-display text-[28px] leading-none font-semibold tabular-nums', tone === 'bad' && 'text-bad', tone === 'warn' && 'text-warn')}>{value}</p>
      {hint ? <p className="mt-2 text-[12px] text-fg-4">{hint}</p> : null}
    </div>
  );
}

/**
 * Painel de métricas: carteira e receita (para quem vê dinheiro), vencimentos
 * dos próximos meses e o ritmo da operação por pessoa. Tudo calculado na hora,
 * das mesmas regras de saúde que a página do cliente usa.
 */
export default async function MetricasPage() {
  const me = await getMe();
  const m = await metricsBoard(me);
  const showMoney = canSeeMoney(me);
  const totalOpen = m.load.reduce((s, p) => s + p.open, 0);
  const done30 = m.load.reduce((s, p) => s + p.done30, 0);
  const onTime30 = m.load.reduce((s, p) => s + p.onTime30, 0);

  return (
    <>
      <PageHeader eyebrow="Métricas" title="Como está a Echo" />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-10 px-5 pt-4 pb-36 md:px-12">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {showMoney ? <Kpi label="Mensalidade" value={money(m.risk.mrr)} hint={`${m.accounts.length} clientes ativos`} /> : <Kpi label="Clientes" value={String(m.accounts.length)} />}
          {showMoney ? <Kpi label="Receita em risco" value={money(m.risk.riskCents)} hint={`${Math.round(m.risk.share * 100)}% da mensalidade`} tone={m.risk.riskCents ? 'bad' : undefined} /> : <Kpi label="Clientes em risco" value={String(m.health.risco)} tone={m.health.risco ? 'bad' : undefined} />}
          <Kpi label="Em onboarding" value={String(m.onboarding)} hint="clientes com serviço começando" />
          <Kpi label="Entregas em 30 dias" value={String(m.delivered.n)} hint={m.delivered.items ? `${m.delivered.items} empresas, ${Math.round((m.delivered.rejected / m.delivered.items) * 100)}% rejeitadas` : 'nenhuma empresa entregue'} />
        </div>

        <section className="grid gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3 px-1">
            <h2 className="font-display text-[19px] font-semibold tracking-[-0.02em]">Saúde da carteira</h2>
            <span className="flex gap-2">
              <Badge tone="green">{m.health.boa} boa</Badge>
              <Badge tone="amber">{m.health.atencao} atenção</Badge>
              <Badge tone="red">{m.health.risco} em risco</Badge>
            </span>
          </div>
          <Card padded={false}>
            <ul className="p-2">
              {[...m.risk.risk, ...m.risk.watch].map((a) => (
                <li key={a.id}>
                  <Link href={`/clientes/${a.id}`} className="grid gap-1 rounded-inner px-4 py-3.5 hover:bg-hover sm:grid-cols-[minmax(0,1fr)_120px_120px] sm:items-center sm:gap-6">
                    <span className="min-w-0">
                      <b className="block truncate text-[14px] font-semibold">{a.name}</b>
                      <span className="block truncate text-[12.5px] text-fg-3">{a.causes.map((c) => c.label).join(' · ')}</span>
                    </span>
                    <span><Badge tone={HEALTH_TONE[a.health]}>{HEALTH_LABEL[a.health]}</Badge></span>
                    {showMoney ? <span className="text-[13.5px] font-medium tabular-nums sm:text-right">{money(a.mrrCents)}</span> : <span />}
                  </Link>
                </li>
              ))}
              {!m.risk.risk.length && !m.risk.watch.length ? <li className="px-4 py-4 text-[13px] text-fg-3">Todos os clientes estão com saúde boa.</li> : null}
            </ul>
          </Card>
        </section>

        {showMoney ? (
          <section className="grid gap-4">
            <div className="px-1">
              <h2 className="font-display text-[19px] font-semibold tracking-[-0.02em]">Vencimentos dos próximos meses</h2>
              <p className="mt-1 text-[13px] text-fg-3">Mensalidade dos contratos que terminam em cada mês. Sem renovação automática, ela entra na receita em risco quando faltar 30 dias.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {m.byMonth.map((mo) => (
                <div key={mo.month} className="grid content-start gap-4 rounded-card bg-surface p-6 shadow-surface">
                  <p className="text-[13px] font-medium text-fg-2 capitalize">{MONTH.format(new Date(`${mo.month}T12:00:00Z`))}</p>
                  <div>
                    <p className={cx('font-display text-[24px] leading-none font-semibold tabular-nums', mo.exposed ? 'text-bad' : 'text-fg-3')}>{money(mo.exposed)}</p>
                    <p className="mt-1.5 text-[12px] text-fg-4">vence sem renovar{mo.renewing ? ` · ${money(mo.renewing)} renova sozinho` : ''}</p>
                  </div>
                  {mo.accounts.length ? (
                    <ul className="grid gap-2 border-t border-line-soft pt-4 text-[13px]">
                      {mo.accounts.map((a) => (
                        <li key={`${a.id}${a.endOn}`} className="flex items-baseline gap-3">
                          <Link href={`/clientes/${a.id}`} className="min-w-0 flex-1 truncate hover:underline">{a.name}</Link>
                          <span className="text-fg-3 tabular-nums">{shortDate(a.endOn)}</span>
                          {a.autoRenew ? <span className="text-[11.5px] text-ok">renova</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="grid gap-4">
          <div className="px-1">
            <h2 className="font-display text-[19px] font-semibold tracking-[-0.02em]">Operação por pessoa</h2>
            <p className="mt-1 text-[13px] text-fg-3">
              {totalOpen} tarefas abertas, {m.late} atrasadas de cliente. Nos últimos 30 dias, {done30} concluídas{done30 ? `, ${Math.round((onTime30 / done30) * 100)}% no prazo` : ''}.
            </p>
          </div>
          <Card padded={false}>
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="text-left text-[11.5px] tracking-[0.08em] text-fg-3 uppercase">
                  <th className="px-6 py-4 font-medium">Pessoa</th>
                  <th className="px-4 py-4 text-right font-medium">Abertas</th>
                  <th className="px-4 py-4 text-right font-medium">Atrasadas</th>
                  <th className="hidden px-4 py-4 text-right font-medium sm:table-cell">Feitas em 30 dias</th>
                  <th className="hidden px-6 py-4 text-right font-medium sm:table-cell">No prazo</th>
                </tr>
              </thead>
              <tbody>
                {m.load.map((p) => (
                  <tr key={p.id} className="border-t border-line-soft tabular-nums">
                    <td className="px-6 py-4 font-medium">{p.name}</td>
                    <td className="px-4 py-4 text-right">{p.open}</td>
                    <td className={cx('px-4 py-4 text-right', p.late > 0 && 'font-medium text-bad')}>{p.late}</td>
                    <td className="hidden px-4 py-4 text-right sm:table-cell">{p.done30}</td>
                    <td className="hidden px-6 py-4 text-right text-fg-3 sm:table-cell">{p.done30 ? `${Math.round((p.onTime30 / p.done30) * 100)}%` : '·'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      </div>
    </>
  );
}
