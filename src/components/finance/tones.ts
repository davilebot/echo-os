import type { BadgeTone } from '@/components/ui';
import { daysBetween, todayISO } from '@/lib/format';
import type { EntryRow, EntryStatus } from '@/lib/finance';

/** Cor só com significado: verde entrou, vermelho atrasou, âmbar parcial, cinza previsto. */
export const STATUS_TONE: Record<EntryStatus, BadgeTone> = { previsto: 'gray', vencido: 'red', parcial: 'amber', pago: 'green', cancelado: 'gray' };

export function STATUS_TEXT(e: Pick<EntryRow, 'status' | 'dueOn' | 'kind'>): string {
  if (e.status === 'vencido') {
    const d = daysBetween(e.dueOn, todayISO());
    return `Vencido há ${d} ${d === 1 ? 'dia' : 'dias'}`;
  }
  if (e.status === 'pago') return e.kind === 'receita' ? 'Recebido' : 'Pago';
  return { previsto: 'Previsto', parcial: 'Parcial', cancelado: 'Cancelado' }[e.status] ?? e.status;
}
