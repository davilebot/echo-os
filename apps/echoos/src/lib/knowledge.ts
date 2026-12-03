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
export type Area = { id: number; name: string; kind: 'pessoal' | 'departamento' | 'empresa'; mine: boolean };
export const areaName = (env: { name: string; kind: string }) => (env.kind === 'pessoal' ? 'Pessoal' : env.name);
