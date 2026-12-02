import { desc, eq } from 'drizzle-orm';
import Link from 'next/link';

import { markRead } from '@/app/(app)/task-actions';
import { cx } from '@/components/cx';
import { Icon, type IconName } from '@/components/icons';
import { Button, EmptyState, PageHeader } from '@/components/ui';
import { db } from '@/db';
import { notifications } from '@/db/schema';
import { relativeTime } from '@/lib/format';
import { getMe } from '@/lib/session';

export const metadata = { title: 'Caixa de entrada' };

const EVENT_ICON: Record<string, IconName> = { mencao: 'conversas', atribuicao: 'tarefa', bloqueio_resolvido: 'bloqueio', prazo: 'relogio', comentario: 'nota' };

function hrefOf(type: string, id: number) {
  if (type === 'tarefa') return `/caixa?tarefa=${id}`;
  if (type === 'conta') return `/clientes/${id}`;
  if (type === 'pagina') return `/paginas/${id}`;
  return '/caixa';
}

export default async function CaixaPage() {
  const me = await getMe();
  const rows = await db.select().from(notifications).where(eq(notifications.personId, me.id)).orderBy(desc(notifications.createdAt)).limit(100);
  const unread = rows.filter((r) => !r.readAt).length;
  return (
    <>
      <PageHeader
        title="Caixa de entrada"
        actions={unread ? <form action={async () => { 'use server'; await markRead(); }}><Button type="submit" variant="secondary">Marcar tudo como lido</Button></form> : null}
      />
      <div className="mx-auto w-full max-w-[760px] px-4 pt-2 pb-32 md:px-10">
        {!rows.length ? (
          <EmptyState icon="caixa" title="Tudo em dia" description="Menções, atribuições e prazos chegam aqui." />
        ) : (
          <ul className="overflow-hidden rounded-card bg-surface p-1.5 shadow-surface">
            {rows.map((n) => (
              <li key={n.id}>
                <Link href={hrefOf(n.entityType, n.entityId)} scroll={false} className="flex min-h-14 items-center gap-3 rounded-inner px-3 py-2 hover:bg-hover">
                  <span className={cx('size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-accent-mark')} />
                  <Icon name={EVENT_ICON[n.event] ?? 'sino'} className="size-4 shrink-0 text-fg-3" />
                  <span className={cx('min-w-0 flex-1 text-[13.5px]', n.readAt ? 'text-fg-2' : 'font-medium')}>{n.title}</span>
                  <span className="shrink-0 text-[12px] text-fg-4">{relativeTime(n.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
