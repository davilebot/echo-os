/*
 * Traz clientes de fora (por exemplo, do Notion) para o EchoOS, pelo mesmo caminho do
 * "Novo cliente": empresa, conta, contrato, itens e as rotinas de cada serviço.
 * Os dados chegam pela entrada padrão, em JSON, para não ficarem no repositório:
 *
 *   npx tsx scripts/importar-clientes.ts < clientes.json
 *
 * Cada cliente: { nome, razaoSocial?, responsavel (nome da pessoa no EchoOS), contrato: {
 * titulo, inicio (AAAA-MM-DD), fidelidadeMeses?, itens: [{ servico, valor, volume? }] } }.
 * Cliente que já existe com o mesmo nome fica como está. Responsável ou serviço que não
 * existe para tudo antes de gravar.
 */
import { and, eq, ilike } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import * as s from '../src/db/schema';
import { provisionItem } from '../src/lib/routine-engine';

type Item = { servico: string; valor: number; volume?: number };
type Cliente = { nome: string; razaoSocial?: string; responsavel: string; contrato: { titulo: string; inicio: string; fidelidadeMeses?: number; itens: Item[] } };

const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const db = drizzle(sql, { schema: s });

async function one<T>(rows: Promise<T[]>, what: string): Promise<T> {
  const found = await rows;
  if (found.length !== 1) throw new Error(`${what}: ${found.length ? 'mais de um encontrado' : 'não encontrado'}.`);
  return found[0];
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não definida.');
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const clientes: Cliente[] = JSON.parse(input);
  const actor = await one(db.select({ id: s.people.id }).from(s.people).innerJoin(s.roles, eq(s.roles.id, s.people.roleId)).where(and(eq(s.roles.key, 'diretoria'), eq(s.people.active, true))).limit(1), 'Pessoa da diretoria');

  // Confere tudo antes de gravar qualquer cliente.
  const prontos = [];
  for (const c of clientes) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.contrato.inicio)) throw new Error(`${c.nome}: início do contrato inválido.`);
    const owner = await one(db.select({ id: s.people.id }).from(s.people).where(and(ilike(s.people.name, `${c.responsavel}%`), eq(s.people.active, true))), `${c.nome}: responsável "${c.responsavel}" (cadastre em Ajustes, Equipe)`);
    const itens = [];
    for (const i of c.contrato.itens) {
      if (!(i.valor >= 0)) throw new Error(`${c.nome}: valor inválido em ${i.servico}.`);
      const svc = await one(db.select({ id: s.services.id, billing: s.services.billingDefault }).from(s.services).where(eq(s.services.name, i.servico)), `${c.nome}: serviço "${i.servico}"`);
      itens.push({ ...i, svc });
    }
    prontos.push({ c, owner, itens });
  }

  for (const { c, owner, itens } of prontos) {
    const [dup] = await db.select({ id: s.accounts.id }).from(s.accounts).innerJoin(s.organizations, eq(s.organizations.id, s.accounts.organizationId)).where(eq(s.organizations.tradeName, c.nome));
    if (dup) {
      console.log(`Já existe: ${c.nome}`);
      continue;
    }
    const itemIds = await db.transaction(async (tx) => {
      const [org] = await tx.insert(s.organizations).values({ tradeName: c.nome, legalName: c.razaoSocial ?? null }).returning();
      const [account] = await tx.insert(s.accounts).values({ organizationId: org.id, ownerId: owner.id }).returning();
      const { titulo, inicio, fidelidadeMeses } = c.contrato;
      const [contract] = await tx.insert(s.contracts).values({ accountId: account.id, title: titulo, signedOn: inicio, startOn: inicio, loyaltyMonths: fidelidadeMeses ?? null }).returning();
      await tx.insert(s.auditLog).values({ entityType: 'contrato', entityId: contract.id, field: 'criado', after: c.nome as never, actorId: actor.id });
      const rows = await tx
        .insert(s.contractItems)
        .values(itens.map((i) => ({ contractId: contract.id, serviceId: i.svc.id, billing: i.svc.billing, amountCents: Math.round(i.valor * 100), volumePerCycle: i.volume ?? null, startOn: inicio, phase: 'onboarding' as const })))
        .returning({ id: s.contractItems.id });
      return rows.map((r) => r.id);
    });
    for (const id of itemIds) await provisionItem(db, id, actor.id, owner.id);
    console.log(`Importado: ${c.nome}`);
  }
}

main()
  .then(() => sql.end())
  .catch(async (error) => {
    console.error(error.message ?? error);
    await sql.end();
    process.exit(1);
  });
