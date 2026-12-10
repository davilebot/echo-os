import type { IconName } from '@/components/icons';
import type { PageKind } from '@/db/schema';

/** Os tipos de página do Conhecimento, com o rótulo e o ícone que as telas mostram. */
export const PAGE_KINDS: Record<PageKind, { label: string; icon: IconName }> = {
  documento: { label: 'Documento', icon: 'pagina' },
  processo: { label: 'Processo', icon: 'setas' },
  playbook: { label: 'Playbook', icon: 'livro' },
  ata: { label: 'Ata', icon: 'reuniao' },
  decisao: { label: 'Decisão', icon: 'alvo' },
  skill: { label: 'Skill', icon: 'console' },
  nota: { label: 'Nota', icon: 'nota' },
  diario: { label: 'Diário', icon: 'calendario' },
};

export type PageStatus = 'rascunho' | 'em_revisao' | 'vigente' | 'descontinuada';

export const PAGE_STATUS: Record<PageStatus, { label: string; tone: 'gray' | 'amber' | 'green' | 'red' }> = {
  rascunho: { label: 'Rascunho', tone: 'gray' },
  em_revisao: { label: 'Em revisão', tone: 'amber' },
  vigente: { label: 'Vigente', tone: 'green' },
  descontinuada: { label: 'Descontinuada', tone: 'red' },
};

export const kindLabel = (kind: string) => PAGE_KINDS[kind as PageKind]?.label ?? kind;
export const kindIcon = (kind: string): IconName => PAGE_KINDS[kind as PageKind]?.icon ?? 'pagina';

/** Uma área como as telas a mostram: o pessoal de cada um vira só "Pessoal". */
export type Area = { id: number; name: string; kind: 'pessoal' | 'departamento' | 'empresa' };
export const areaName = (env: { name: string; kind: string }) => (env.kind === 'pessoal' ? 'Pessoal' : env.name);

/** Uma página como a lista e a árvore do Conhecimento a mostram. */
export type KnowledgeRow = {
  id: number;
  title: string;
  kind: string;
  status: string;
  areaId: number | null;
  parentId: number | null;
  entityType: string | null;
  entityId: number | null;
  client: string | null;
  updatedAt: string;
  owner: string | null;
  backlinks: number;
  archived: boolean;
};

export const isClientPage = (r: { entityType: string | null }) => r.entityType === 'conta';

/** A página e todas as que estão dentro dela, em qualquer nível. */
export function subtreeIds(rows: Array<{ id: number; parentId: number | null }>, rootId: number) {
  const ids = new Set([rootId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of rows) if (r.parentId !== null && ids.has(r.parentId) && !ids.has(r.id)) ids.add(r.id), (grew = true);
  }
  return ids;
}
