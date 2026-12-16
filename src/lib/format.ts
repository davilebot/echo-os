/** Formatação compartilhada (servidor e cliente). Fuso de São Paulo. */

export const TZ = 'America/Sao_Paulo';

export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

// Feriados nacionais de data fixa; os móveis vêm da Páscoa (movable).
const HOLIDAYS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);

/** Domingo de Páscoa (algoritmo de Meeus/Butcher, calendário gregoriano). */
export function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Feriados que mudam de data: segunda e terça de Carnaval, Sexta-feira Santa e Corpus Christi. */
function movable(year: number): Set<string> {
  const e = easter(year);
  return new Set([-48, -47, -2, 60].map((n) => addDays(e, n)));
}

/** Prazo de rotina que cai em fim de semana ou feriado nacional (fixo ou móvel) vai para o próximo dia útil. */
export function workday(iso: string): string {
  let day = iso;
  for (;;) {
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6 && !HOLIDAYS.has(day.slice(5)) && !movable(Number(day.slice(0, 4))).has(day)) return day;
    day = addDays(day, 1);
  }
}

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((Date.parse(`${toISO}T12:00:00Z`) - Date.parse(`${fromISO}T12:00:00Z`)) / 86_400_000);
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "3 dez" ou "3 dez 2025" se for de outro ano. */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const sameYear = y === Number(todayISO().slice(0, 4));
  return `${d} ${MONTHS[m - 1]}${sameYear ? '' : ` ${y}`}`;
}

export function longDate(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
}

/** Prazo relativo: "hoje", "amanhã", "em 3 dias", "atrasada há 2 dias". */
export function dueLabel(iso: string | null, done = false): { text: string; tone: 'gray' | 'amber' | 'red' } {
  if (!iso) return { text: 'Sem prazo', tone: 'gray' };
  const diff = daysBetween(todayISO(), iso);
  if (done) return { text: shortDate(iso), tone: 'gray' };
  if (diff < 0) return { text: `Atrasada há ${-diff} ${diff === -1 ? 'dia' : 'dias'}`, tone: 'red' };
  if (diff === 0) return { text: 'Vence hoje', tone: 'amber' };
  if (diff === 1) return { text: 'Amanhã', tone: 'gray' };
  if (diff < 7) return { text: `Em ${diff} dias`, tone: 'gray' };
  return { text: shortDate(iso), tone: 'gray' };
}

export function money(cents: number | null | undefined): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: cents && cents % 100 ? 2 : 0 }).format((cents ?? 0) / 100);
}

export function cnpjLabel(cnpj: string | null): string {
  if (!cnpj || cnpj.length !== 14) return cnpj ?? '';
  return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
}

export function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function relativeTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const minutes = Math.round((Date.now() - d.getTime()) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 30) return `há ${days} dias`;
  return shortDate(d.toISOString());
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Aviso de quando mudar um prazo empurrou os passos seguintes da rotina. */
export const shiftedNote = (moved: number) => (moved === 1 ? 'Prazo salvo. O passo seguinte andou junto.' : `Prazo salvo. Os ${moved} passos seguintes andaram junto.`);

/** Data digitada pela metade (ano com menos de 4 dígitos) não vai para o servidor. */
export const isFullDate = (iso: string) => /^(19|20)\d{2}-\d{2}-\d{2}$/.test(iso);
