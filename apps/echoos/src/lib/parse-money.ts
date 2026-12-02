/** Valor em reais no jeito brasileiro ("1.500,50", "1500", "1500.5") para centavos. NaN se não for número. */
export function parseMoney(raw: string): number {
  const text = raw.replace(/[R$\s]/g, '');
  if (!text) return 0;
  const normal = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, '') : text;
  const value = Number(normal);
  return Number.isFinite(value) ? Math.round(value * 100) : Number.NaN;
}
