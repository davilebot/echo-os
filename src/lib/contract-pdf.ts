import 'server-only';



/*
 * Lê os campos do contrato padrão da Echo (o PDF assinado no Autentique).
 * O modelo tem uma tabela de qualificação e cláusulas com frases fixas; o que
 * não for achado fica vazio para a diretoria completar na revisão.
 */

export type ContractFacts = {
  legalName: string | null;
  cnpj: string | null;
  address: string | null;
  city: string | null;
  uf: string | null;
  representative: string | null;
  email: string | null;
  financeName: string | null;
  financePhone: string | null;
  invoiceEmail: string | null;
  monthlyCents: number | null;
  billingDay: number | null;
  firstDueOn: string | null;
  months: number | null;
  autoRenew: boolean;
  adjustIndex: 'IPCA' | 'IGPM' | null;
  leadsPerMonth: number | null;
};

const LABELS = ['Razão Social', 'CNPJ', 'Endereço', 'Representante Legal', 'CPF do Representante', 'E-mail para Nota Fiscal', 'E-mail', 'Contato Financeiro', 'CONTRATADA:'];

/** Valor de um rótulo da tabela de qualificação: tudo até o próximo rótulo. */
function field(block: string, label: string): string | null {
  const next = LABELS.filter((l) => l !== label).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const m = new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(.+?)(?:\\s+(?=${next})|$)`).exec(block);
  return m?.[1].trim() || null;
}

const money = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100);
const isoFromBr = (v: string) => { const [d, m, y] = v.split('/'); return `${y}-${m}-${d}`; };

/** Pura: recebe o texto do PDF (espaços já tanto faz) e devolve o que achou. */
export function readContractText(raw: string): ContractFacts {
  const text = raw.replace(/\s+/g, ' ');
  const block = /CONTRATANTE:\s*(.+?)\s*CONTRATADA:/.exec(text)?.[1] ?? '';
  const cnpj = (field(block, 'CNPJ') ?? '').replace(/\D/g, '');
  const address = field(block, 'Endereço');
  const place = address ? /([^—,]+?)\s*\/\s*([A-Z]{2})\b/.exec(address) : null;
  const finance = field(block, 'Contato Financeiro');
  const [financeName, financePhone] = finance ? finance.split(/\s+[—–-]\s+/) : [null, null];
  const value = /valor (?:fixo )?de R\$\s*([\d.]+,\d{2})[^.]*?mensa/i.exec(text);
  const day = /até o dia (\d{1,2})\b/i.exec(text);
  const first = /primeiro pagamento será devido até (\d{2}\/\d{2}\/\d{4})/i.exec(text);
  const months = /vigorará pelo prazo de (\d+)\s*\([^)]*\)\s*mes/i.exec(text);
  const index = /reajustados anualmente pelo (IPCA|IGP-?M)/i.exec(text);
  const leads = /meta mensal de entrega é de (\d+)/i.exec(text) ?? /(\d+)\s*\([^)]*\)\s*leads qualificados/i.exec(text);
  return {
    legalName: field(block, 'Razão Social'),
    cnpj: cnpj.length === 14 ? cnpj : null,
    address,
    city: place?.[1].trim() ?? null,
    uf: place?.[2] ?? null,
    representative: field(block, 'Representante Legal'),
    email: field(block, 'E-mail')?.toLowerCase() ?? null,
    financeName: financeName?.trim() || null,
    financePhone: financePhone?.trim() || null,
    invoiceEmail: field(block, 'E-mail para Nota Fiscal')?.toLowerCase() ?? null,
    monthlyCents: value ? money(value[1]) : null,
    billingDay: day && Number(day[1]) >= 1 && Number(day[1]) <= 28 ? Number(day[1]) : null,
    firstDueOn: first ? isoFromBr(first[1]) : null,
    months: months ? Number(months[1]) : null,
    autoRenew: /automaticamente renovado/i.test(text),
    adjustIndex: index ? (index[1].toUpperCase().startsWith('IGP') ? 'IGPM' : 'IPCA') : null,
    leadsPerMonth: leads ? Number(leads[1]) : null,
  };
}

/** Texto de um PDF. */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  return text;
}
