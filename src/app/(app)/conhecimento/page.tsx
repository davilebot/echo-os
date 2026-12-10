import { Suspense } from 'react';

import { canConfigure } from '@/lib/access';
import { getMe } from '@/lib/session';
import { KnowledgeBrowser } from './KnowledgeBrowser';
import { loadKnowledge } from './load';

export const metadata = { title: 'Conhecimento' };

/** O segundo cérebro: áreas e árvore de páginas à esquerda, páginas em tabela à direita. */
export default async function ConhecimentoPage() {
  const me = await getMe();
  const { areas, rows } = await loadKnowledge(me);
  return (
    <Suspense>
      <KnowledgeBrowser areas={areas} rows={rows} canManage={canConfigure(me)} />
    </Suspense>
  );
}
