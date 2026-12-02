import type { BadgeTone } from '@/components/ui';

export type Health = 'boa' | 'atencao' | 'risco';
export type AccountStatus = 'onboarding' | 'ongoing' | 'em_risco' | 'inativo';

export const HEALTH_TONE: Record<Health, BadgeTone> = { boa: 'green', atencao: 'amber', risco: 'red' };
export const STATUS_TONE: Record<AccountStatus, BadgeTone> = { onboarding: 'blue', ongoing: 'green', em_risco: 'red', inativo: 'gray' };
