import Link from 'next/link';

import { Badge, EmptyState, PageHeader } from '@/components/ui';
import { canSeeMoney } from '@/lib/access';
import { HEALTH_LABEL, STATUS_LABEL, listAccounts } from '@/lib/accounts';
import { money, shortDate } from '@/lib/format';
import { getMe } from '@/lib/session';
import { HEALTH_TONE, STATUS_TONE } from '@/lib/tones';

export const metadata = { title: 'Clientes' };

/** Base de clientes: cada coluna é um campo calculado ou da base, nunca texto solto. */
export default async function ClientesPage() {
  const me = await getMe();
  const accounts = await listAccounts(me);
  const money$ = canSeeMoney(me);
  return (
    <>
      <PageHeader title="Clientes" actions={<span className="text-[13px] text-fg-3">{accounts.length} na carteira{money$ ? ` · ${money(accounts.reduce((s, a) => s + a.mrrCents, 0))} por mês` : ''}</span>} />
      <div className="mx-auto w-full max-w-[1180px] px-4 pt-2 pb-32 md:px-10">
        {!accounts.length ? (
          <EmptyState icon="empresa" title="Nenhum cliente visível" description="Você vê os clientes que são seus ou que foram compartilhados com você." />
        ) : (
          <div className="overflow-x-auto rounded-card bg-surface shadow-surface">
            <table className="w-full min-w-[860px] text-[13px]">
              <thead className="text-left text-[12px] text-fg-3">
                <tr className="border-b border-line-soft">
                  <th className="px-5 py-2.5 font-medium">Cliente</th>
                  <th className="px-3 py-2.5 font-medium">Situação</th>
                  <th className="px-3 py-2.5 font-medium">Saúde</th>
                  <th className="px-3 py-2.5 font-medium">Serviços</th>
                  <th className="px-3 py-2.5 font-medium">Responsável</th>
                  {money$ ? <th className="px-3 py-2.5 text-right font-medium">Mensal</th> : null}
                  <th className="px-3 py-2.5 text-right font-medium">Tarefas</th>
                  <th className="px-3 py-2.5 font-medium">Contrato até</th>
                  <th className="px-5 py-2.5 font-medium">Último contato</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} className="group border-b border-line-soft last:border-0 hover:bg-hover">
                    <td className="px-5 py-3">
                      <Link href={`/clientes/${a.id}`} className="grid">
                        <b className="font-semibold group-hover:underline">{a.name}</b>
                        <span className="text-[12px] text-fg-3">{a.segment ?? ''}{a.city ? ` · ${a.city}` : ''}</span>
                      </Link>
                    </td>
                    <td className="px-3 py-3"><Badge tone={STATUS_TONE[a.status]} dot>{STATUS_LABEL[a.status]}</Badge></td>
                    <td className="px-3 py-3" title={a.causes.map((c) => c.label).join('\n')}><Badge tone={HEALTH_TONE[a.health]}>{HEALTH_LABEL[a.health]}</Badge></td>
                    <td className="px-3 py-3">{a.services.map((s) => s.name).join(', ')}</td>
                    <td className="px-3 py-3">{a.owner}</td>
                    {money$ ? <td className="px-3 py-3 text-right tabular-nums">{money(a.mrrCents)}</td> : null}
                    <td className="px-3 py-3 text-right tabular-nums">{a.openTasks}{a.lateTasks ? <span className="text-bad"> · {a.lateTasks} atrasadas</span> : null}</td>
                    <td className="px-3 py-3 tabular-nums">{shortDate(a.nextContractEnd)}</td>
                    <td className="px-5 py-3 text-fg-2">{a.lastContactDays === null ? 'Nunca' : a.lastContactDays === 0 ? 'Hoje' : `Há ${a.lastContactDays} dias`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
