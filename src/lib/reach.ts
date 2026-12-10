/** Até onde um papel enxerga clientes e, por eles, projetos e tarefas (`permissions` conta/ver). */
export type Reach = 'proprio' | 'subordinados' | 'departamento' | 'tudo';
export const REACH_LABEL: Record<Reach, string> = { proprio: 'Só os seus', subordinados: 'Os seus e os da equipe', departamento: 'Os do time inteiro', tudo: 'Todos' };
