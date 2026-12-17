import type { TaxonomyKey } from '@/db/schema';

/**
 * Listas que nascem com o banco. A chave é usada no código (formulários e
 * regras), então não muda; nome, valores, ordem e o que está ativo a diretoria
 * edita em Ajustes. Quem roda a migração recebe as mesmas listas que o seed.
 */
export const SYSTEM_LISTS: Array<{ key: TaxonomyKey; name: string; description: string; group: ListGroup }> = [
  { key: 'segmento', name: 'Segmentos', description: 'Segmento da empresa. Usado na ficha do cliente, nos filtros da carteira e no ICP.', group: 'cadastro' },
  { key: 'porte', name: 'Portes', description: 'Tamanho da empresa por número de funcionários. Usado na ficha do cliente e no ICP.', group: 'cadastro' },
  { key: 'estado', name: 'Estados', description: 'As UFs. O cliente tem um estado na ficha; cada estado diz a que região pertence. Usado na ficha e no ICP.', group: 'cadastro' },
  { key: 'origem_conta', name: 'Origens de cliente', description: 'Por qual canal o cliente chegou. Usado na ficha do cliente.', group: 'cadastro' },
  { key: 'cargo', name: 'Cargos', description: 'Cargos das pessoas dos clientes e de quem a Echo prospecta. Cada cargo tem área e senioridade. Usado nos contatos e no ICP.', group: 'cadastro' },
  { key: 'motivo_saude', name: 'Motivos de saúde', description: 'Motivo de um sinal de atenção ou risco na conta.', group: 'relacionamento' },
  { key: 'tipo_interacao', name: 'Tipos de interação', description: 'Como foi o contato registrado com o cliente.', group: 'relacionamento' },
  { key: 'motivo_encerramento', name: 'Motivos de encerramento', description: 'Por que um contrato foi encerrado. Pedido ao encerrar o contrato.', group: 'relacionamento' },
  { key: 'regiao', name: 'Regiões', description: 'Grupos de estados, como Sul e Sudeste. Só para o ICP: o cliente tem estado, e a região vem dele.', group: 'icp' },
  { key: 'area', name: 'Áreas', description: 'Áreas da empresa prospectada. Usado no ICP e no campo Área de cada cargo.', group: 'icp' },
  { key: 'senioridade', name: 'Senioridades', description: 'Nível hierárquico. Usado no ICP e no campo Senioridade de cada cargo.', group: 'icp' },
  { key: 'motivo_rejeicao', name: 'Motivos de rejeição', description: 'Motivo principal das rejeições na conferência de uma parcial.', group: 'entregas' },
  { key: 'tema_treinamento', name: 'Temas de treinamento', description: 'Assuntos das sessões de treinamento. Sugeridos ao registrar a sessão.', group: 'entregas' },
  { key: 'motivo_bloqueio', name: 'Motivos de bloqueio', description: 'Por que uma tarefa está parada.', group: 'tarefas' },
];

export type ListGroup = 'tarefas' | 'cadastro' | 'relacionamento' | 'icp' | 'entregas' | 'livres';

export const LIST_GROUPS: Array<{ key: ListGroup; name: string }> = [
  { key: 'cadastro', name: 'Cadastro do cliente' },
  { key: 'relacionamento', name: 'Relacionamento' },
  { key: 'icp', name: 'Só do ICP' },
  { key: 'tarefas', name: 'Tarefas' },
  { key: 'entregas', name: 'Entregas' },
  { key: 'livres', name: 'Listas criadas por você' },
];

export const groupOf = (key: string): ListGroup => SYSTEM_LISTS.find((l) => l.key === key)?.group ?? 'livres';

/** Chave de uma lista nova a partir do nome: "Canais de venda" vira "canais_de_venda". */
export function listKey(name: string) {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'lista'
  );
}

/** Para comparar valores digitados: sem acento, sem caixa, espaços únicos. */
export const sameText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Acha o valor pelo nome ou por um apelido. */
export function findValue<T extends { label: string; aliases: string[] }>(values: T[], text: string): T | undefined {
  const wanted = sameText(text);
  return values.find((v) => sameText(v.label) === wanted) ?? values.find((v) => v.aliases.some((a) => sameText(a) === wanted));
}
