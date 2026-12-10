'use server';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { db } from '@/db';
import { auditLog, costCenters, finAccounts, finCategories, finRecurrences, finTransfers, ledgerEntries, organizations, settlements } from '@/db/schema';
import { todayISO } from '@/lib/format';
import { linkAsaasCustomer, syncAsaas, type AsaasSyncResult } from '@/lib/asaas';
import { canUseFinance, listEntries } from '@/lib/finance';
import { getMe, type Me } from '@/lib/session';

export type Result = { ok: true; id?: number } | { ok: false; error: string };

async function finMe(): Promise<Me> {
  const me = await getMe();
  if (!canUseFinance(me)) throw new Error('Só a diretoria acessa o financeiro.');
  return me;
}

const done = (id?: number): Result => {
  revalidatePath('/financeiro', 'layout');
  return { ok: true, id };
};

const audit = (me: Me, entityType: 'lancamento' | 'recorrencia', entityId: number, field: string, before: unknown, after: unknown) =>
  db.insert(auditLog).values({ entityType, entityId, field, before: before as never, after: after as never, actorId: me.id, origin: 'humano' });

/** "1.234,56", "1234,56", "1234.56" ou "R$ 1.234" viram centavos. */
async function parseMoney(raw: string): Promise<number | null> {
  const v = raw.replace(/[R$\s]/g, '');
  if (!v) return null;
  const normalized = v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const optId = z.preprocess((v) => (v === '' || v === null || v === undefined ? null : Number(v)), z.number().int().positive().nullable());
const reqId = (msg: string) => z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : Number(v)), z.number({ required_error: msg, invalid_type_error: msg }).int().positive());
const text = (msg: string) => z.string().trim().min(1, msg).max(200);

const firstError = (e: z.ZodError) => e.issues[0]?.message ?? 'Confira os campos.';

/** Fornecedor novo digitado no campo: vira organização sem CNPJ. */
async function supplierFrom(form: FormData): Promise<number | null> {
  const name = String(form.get('newSupplier') ?? '').trim();
  if (name) {
    const [existing] = await db.select({ id: organizations.id }).from(organizations).where(sql`lower(${organizations.tradeName}) = lower(${name})`);
    if (existing) return existing.id;
    const [org] = await db.insert(organizations).values({ tradeName: name }).returning({ id: organizations.id });
    return org.id;
  }
  const id = Number(form.get('supplierId') || 0);
  return id > 0 ? id : null;
}

/* =============================================================================
   Lançamentos
   ========================================================================== */

const EntrySchema = z.object({
  id: optId,
  kind: z.enum(['receita', 'despesa']),
  title: text('Dê uma descrição curta.'),
  dueOn: iso,
  accrualMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Escolha o mês de referência.'),
  categoryId: reqId('Escolha a categoria.'),
  finAccountId: optId,
  costCenterId: optId,
  accountId: optId,
  note: z.string().trim().max(2000).optional().transform((v) => v || null),
});

export async function saveEntry(_: Result | null, form: FormData): Promise<Result> {
  try {
    const me = await finMe();
    const parsed = EntrySchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
    const amountCents = await parseMoney(String(form.get('amount') ?? ''));
    if (!amountCents) return { ok: false, error: 'Informe um valor maior que zero.' };
    const d = parsed.data;
    const [cat] = await db.select().from(finCategories).where(eq(finCategories.id, d.categoryId));
    if (!cat || cat.kind !== d.kind) return { ok: false, error: 'A categoria não combina com o tipo do lançamento.' };
    const supplierId = await supplierFrom(form);
    const values = {
      kind: d.kind,
      title: d.title,
      amountCents,
      dueOn: d.dueOn,
      accrualMonth: `${d.accrualMonth}-01`,
      categoryId: d.categoryId,
      finAccountId: d.finAccountId,
      costCenterId: d.costCenterId,
      accountId: d.accountId,
      supplierId,
      note: d.note,
    };

    if (d.id) {
      const [before] = await listEntries({ ids: [d.id] });
      if (!before) return { ok: false, error: 'Lançamento não encontrado.' };
      if (before.status === 'cancelado') return { ok: false, error: 'Lançamento cancelado não se edita. Restaure antes.' };
      // A sincronização reescreve estes campos; editar aqui seria perdido sem aviso.
      if (before.origin === 'asaas' && (before.title !== d.title || before.amountCents !== amountCents || before.dueOn !== d.dueOn || before.accrualMonth !== `${d.accrualMonth}-01` || before.kind !== d.kind || before.accountId !== d.accountId)) {
        return { ok: false, error: 'Este lançamento vem do Asaas. Mude descrição, valor, vencimento ou cliente lá no Asaas; aqui dá para ajustar categoria, centro de custo e observação.' };
      }
      if (amountCents < before.paidCents) return { ok: false, error: 'O valor não pode ficar menor que o já pago. Estorne uma baixa antes.' };
      if (before.kind !== d.kind && before.paidCents > 0) return { ok: false, error: 'Lançamento com baixa não muda de tipo.' };
      await db.update(ledgerEntries).set(values).where(eq(ledgerEntries.id, d.id));
      if (before.amountCents !== amountCents) await audit(me, 'lancamento', d.id, 'valor', before.amountCents, amountCents);
      if (before.dueOn !== d.dueOn) await audit(me, 'lancamento', d.id, 'vencimento', before.dueOn, d.dueOn);
      return done(d.id);
    }

    const [row] = await db.insert(ledgerEntries).values({ ...values, origin: 'manual', createdById: me.id }).returning({ id: ledgerEntries.id });
    if (form.get('paidNow') === 'on') {
      const paidOn = String(form.get('paidOn') || todayISO());
      await db.insert(settlements).values({ entryId: row.id, amountCents, settledOn: paidOn, finAccountId: d.finAccountId, createdById: me.id });
    }
    return done(row.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível salvar.' };
  }
}

/**
 * Baixa: registra o dinheiro que entrou ou saiu. A trava no banco impede pagar
 * mais que o aberto mesmo com dois cliques ao mesmo tempo.
 */
export async function settleEntry(_: Result | null, form: FormData): Promise<Result> {
  try {
    const me = await finMe();
    const entryId = Number(form.get('entryId'));
    const settledOn = String(form.get('settledOn') || todayISO());
    const finAccountId = Number(form.get('finAccountId') || 0) || null;
    const amountCents = await parseMoney(String(form.get('amount') ?? ''));
    if (!amountCents) return { ok: false, error: 'Informe o valor pago.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(settledOn)) return { ok: false, error: 'Data inválida.' };
    return await db.transaction(async (tx) => {
      const [entry] = await tx.select().from(ledgerEntries).where(eq(ledgerEntries.id, entryId)).for('update');
      if (!entry) return { ok: false, error: 'Lançamento não encontrado.' } as Result;
      if (entry.canceledAt) return { ok: false, error: 'Lançamento cancelado.' } as Result;
      const [{ paid }] = await tx
        .select({ paid: sql<number>`coalesce(sum(${settlements.amountCents}), 0)::bigint`.mapWith(Number) })
        .from(settlements)
        .where(and(eq(settlements.entryId, entryId), isNull(settlements.reversedAt)));
      const open = entry.amountCents - paid;
      if (amountCents > open) return { ok: false, error: `Falta só ${(open / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} neste lançamento.` } as Result;
      await tx.insert(settlements).values({ entryId, amountCents, settledOn, finAccountId: finAccountId ?? entry.finAccountId, createdById: me.id });
      return done(entryId);
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível registrar.' };
  }
}

/** Marcar vários como pagos de uma vez: cada um pelo valor em aberto, na conta prevista. */
export async function settleMany(ids: number[], settledOn: string): Promise<Result> {
  try {
    const me = await finMe();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(settledOn)) return { ok: false, error: 'Data inválida.' };
    const rows = (await listEntries({ ids })).filter((e) => e.openCents > 0);
    if (!rows.length) return { ok: false, error: 'Nada em aberto nos selecionados.' };
    await db.transaction(async (tx) => {
      for (const e of rows) {
        await tx.insert(settlements).values({ entryId: e.id, amountCents: e.openCents, settledOn, finAccountId: e.finAccountId, createdById: me.id });
      }
    });
    return done();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível registrar.' };
  }
}

export async function reverseSettlement(settlementId: number): Promise<Result> {
  try {
    const me = await finMe();
    const [row] = await db.update(settlements).set({ reversedAt: new Date() }).where(and(eq(settlements.id, settlementId), isNull(settlements.reversedAt))).returning();
    if (!row) return { ok: false, error: 'Baixa não encontrada ou já estornada.' };
    await audit(me, 'lancamento', row.entryId, 'estorno', row.amountCents, null);
    return done(row.entryId);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível estornar.' };
  }
}

/** Cancelar guarda motivo e autor. Lançamento com baixa precisa de estorno antes. */
export async function cancelEntry(entryId: number, reason: string): Promise<Result> {
  try {
    const me = await finMe();
    const why = reason.trim();
    if (!why) return { ok: false, error: 'Diga o motivo do cancelamento.' };
    const [entry] = await listEntries({ ids: [entryId] });
    if (!entry) return { ok: false, error: 'Lançamento não encontrado.' };
    if (entry.paidCents > 0) return { ok: false, error: 'Estorne as baixas antes de cancelar.' };
    await db.update(ledgerEntries).set({ canceledAt: new Date(), cancelReason: why, canceledById: me.id }).where(eq(ledgerEntries.id, entryId));
    await audit(me, 'lancamento', entryId, 'cancelamento', null, why);
    return done(entryId);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível cancelar.' };
  }
}

export async function restoreEntry(entryId: number): Promise<Result> {
  try {
    const me = await finMe();
    await db.update(ledgerEntries).set({ canceledAt: null, cancelReason: null, canceledById: null }).where(eq(ledgerEntries.id, entryId));
    await audit(me, 'lancamento', entryId, 'restaurado', null, null);
    return done(entryId);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível restaurar.' };
  }
}

export async function entrySettlements(entryId: number) {
  await finMe();
  return db
    .select({ id: settlements.id, amountCents: settlements.amountCents, settledOn: settlements.settledOn, reversedAt: settlements.reversedAt, finAccount: finAccounts.name })
    .from(settlements)
    .leftJoin(finAccounts, eq(finAccounts.id, settlements.finAccountId))
    .where(eq(settlements.entryId, entryId))
    .orderBy(settlements.settledOn);
}

/* =============================================================================
   Recorrências
   ========================================================================== */

const RecurrenceSchema = z.object({
  id: optId,
  kind: z.enum(['receita', 'despesa']),
  title: text('Dê um nome, como "Assinatura do CRM".'),
  categoryId: reqId('Escolha a categoria.'),
  costCenterId: optId,
  finAccountId: optId,
  accountId: optId,
  frequency: z.enum(['mensal', 'anual']),
  dayOfMonth: z.coerce.number().int().min(1, 'Dia entre 1 e 31.').max(31, 'Dia entre 1 e 31.'),
  startOn: iso,
  endOn: z.string().optional().transform((v) => v || null),
});

/**
 * Mudar o valor de uma recorrência vale dali em diante: os previstos ainda sem
 * baixa do mês atual e seguintes são atualizados; os pagos ficam como estão.
 */
export async function saveRecurrence(_: Result | null, form: FormData): Promise<Result> {
  try {
    const me = await finMe();
    const parsed = RecurrenceSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
    const amountCents = await parseMoney(String(form.get('amount') ?? ''));
    if (!amountCents) return { ok: false, error: 'Informe um valor maior que zero.' };
    const d = parsed.data;
    if (d.endOn && d.endOn < d.startOn) return { ok: false, error: 'O fim vem antes do início.' };
    const [cat] = await db.select().from(finCategories).where(eq(finCategories.id, d.categoryId));
    if (!cat || cat.kind !== d.kind) return { ok: false, error: 'A categoria não combina com o tipo.' };
    const supplierId = await supplierFrom(form);
    const values = { kind: d.kind, title: d.title, categoryId: d.categoryId, costCenterId: d.costCenterId, finAccountId: d.finAccountId, accountId: d.accountId, supplierId, amountCents, frequency: d.frequency, dayOfMonth: d.dayOfMonth, startOn: d.startOn, endOn: d.endOn };
    if (d.id) {
      await db.update(finRecurrences).set(values).where(eq(finRecurrences.id, d.id));
      const fromMonth = `${todayISO().slice(0, 7)}-01`;
      await db.execute(sql`
        update ledger_entries e set amount_cents = ${amountCents}, title = ${d.title}, category_id = ${d.categoryId},
          cost_center_id = ${d.costCenterId}, fin_account_id = ${d.finAccountId}, supplier_id = ${supplierId}
        where e.recurrence_id = ${d.id} and e.accrual_month >= ${fromMonth} and e.canceled_at is null
          and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)`);
      await audit(me, 'recorrencia', d.id, 'editada', null, values);
      return done(d.id);
    }
    const [row] = await db.insert(finRecurrences).values({ ...values, createdById: me.id }).returning({ id: finRecurrences.id });
    return done(row.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível salvar.' };
  }
}

/** Pausar para de gerar daqui em diante e cancela os previstos futuros ainda sem baixa. */
export async function toggleRecurrence(id: number, active: boolean): Promise<Result> {
  try {
    const me = await finMe();
    await db.update(finRecurrences).set({ active }).where(eq(finRecurrences.id, id));
    if (!active) {
      const today = todayISO();
      await db.execute(sql`
        update ledger_entries e set canceled_at = now(), cancel_reason = 'Recorrência pausada', canceled_by_id = ${me.id}
        where e.recurrence_id = ${id} and e.due_on >= ${today} and e.canceled_at is null
          and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)`);
    }
    await audit(me, 'recorrencia', id, active ? 'retomada' : 'pausada', null, null);
    return done(id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível alterar.' };
  }
}

/* =============================================================================
   Configurações
   ========================================================================== */

const CategorySchema = z.object({
  id: optId,
  name: text('Dê um nome à categoria.'),
  kind: z.enum(['receita', 'despesa']),
  parentId: optId,
  nature: z.enum(['fixa', 'variavel', '']).optional().transform((v) => (v ? v : null)),
});

export async function saveCategory(_: Result | null, form: FormData): Promise<Result> {
  try {
    await finMe();
    const parsed = CategorySchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
    const d = parsed.data;
    if (d.parentId && d.parentId === d.id) return { ok: false, error: 'A categoria não pode ser pai dela mesma.' };
    if (d.parentId) {
      const [parent] = await db.select().from(finCategories).where(eq(finCategories.id, d.parentId));
      if (!parent || parent.kind !== d.kind) return { ok: false, error: 'O grupo precisa ser do mesmo tipo.' };
      if (parent.parentId) return { ok: false, error: 'Use só dois níveis: grupo e categoria.' };
    }
    const values = { name: d.name, kind: d.kind, parentId: d.parentId, nature: d.kind === 'despesa' ? d.nature : null, isTax: form.get('isTax') === 'on' };
    if (d.id) {
      await db.update(finCategories).set(values).where(eq(finCategories.id, d.id));
      return done(d.id);
    }
    const [row] = await db.insert(finCategories).values(values).returning({ id: finCategories.id });
    return done(row.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível salvar.' };
  }
}

const FinAccountSchema = z.object({
  id: optId,
  name: text('Dê um nome à conta.'),
  kind: z.enum(['banco', 'asaas', 'cartao', 'caixa']),
  openingOn: iso,
  closingDay: optId,
  dueDay: optId,
});

export async function saveFinAccount(_: Result | null, form: FormData): Promise<Result> {
  try {
    await finMe();
    const parsed = FinAccountSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
    const d = parsed.data;
    const raw = String(form.get('opening') ?? '').trim();
    const negative = raw.startsWith('-');
    const opening = raw ? await parseMoney(raw.replace(/^-/, '')) : 0;
    if (raw && opening === null) return { ok: false, error: 'Saldo inicial inválido.' };
    const values = { name: d.name, kind: d.kind, openingOn: d.openingOn, openingCents: (opening ?? 0) * (negative ? -1 : 1), closingDay: d.kind === 'cartao' ? d.closingDay : null, dueDay: d.kind === 'cartao' ? d.dueDay : null };
    if (d.id) {
      await db.update(finAccounts).set(values).where(eq(finAccounts.id, d.id));
      return done(d.id);
    }
    const [row] = await db.insert(finAccounts).values(values).returning({ id: finAccounts.id });
    return done(row.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível salvar.' };
  }
}

const CostCenterSchema = z.object({ id: optId, name: text('Dê um nome ao centro de custo.'), kind: z.enum(['servico', 'conta', 'estrutura']) });

export async function saveCostCenter(_: Result | null, form: FormData): Promise<Result> {
  try {
    await finMe();
    const parsed = CostCenterSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
    const d = parsed.data;
    if (d.id) {
      await db.update(costCenters).set({ name: d.name, kind: d.kind }).where(eq(costCenters.id, d.id));
      return done(d.id);
    }
    const [row] = await db.insert(costCenters).values({ name: d.name, kind: d.kind }).returning({ id: costCenters.id });
    return done(row.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível salvar.' };
  }
}

/** Arquivar em vez de apagar: o histórico continua apontando para o cadastro. */
export async function setActive(table: 'categoria' | 'conta' | 'centro', id: number, active: boolean): Promise<Result> {
  try {
    await finMe();
    const t = { categoria: finCategories, conta: finAccounts, centro: costCenters }[table];
    await db.update(t).set({ active }).where(eq(t.id, id));
    return done(id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível alterar.' };
  }
}

/* =============================================================================
   Transferências
   ========================================================================== */

export async function saveTransfer(_: Result | null, form: FormData): Promise<Result> {
  try {
    const me = await finMe();
    const fromId = Number(form.get('fromId'));
    const toId = Number(form.get('toId'));
    const on = String(form.get('on') || todayISO());
    const amountCents = await parseMoney(String(form.get('amount') ?? ''));
    if (!fromId || !toId) return { ok: false, error: 'Escolha as duas contas.' };
    if (fromId === toId) return { ok: false, error: 'Escolha contas diferentes.' };
    if (!amountCents) return { ok: false, error: 'Informe o valor.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return { ok: false, error: 'Data inválida.' };
    const note = String(form.get('note') ?? '').trim() || null;
    const [row] = await db.insert(finTransfers).values({ fromId, toId, amountCents, on, note, createdById: me.id }).returning({ id: finTransfers.id });
    return done(row.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível transferir.' };
  }
}

export async function reverseTransfer(id: number): Promise<Result> {
  try {
    await finMe();
    await db.update(finTransfers).set({ reversedAt: new Date() }).where(and(eq(finTransfers.id, id), isNull(finTransfers.reversedAt)));
    return done(id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível estornar.' };
  }
}

/* =============================================================================
   Asaas
   ========================================================================== */

export async function syncAsaasNow(): Promise<({ ok: true } & AsaasSyncResult) | { ok: false; error: string }> {
  try {
    const me = await finMe();
    const result = await syncAsaas(me.id);
    revalidatePath('/financeiro', 'layout');
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível sincronizar com o Asaas.' };
  }
}

/** Liga o cliente do Asaas à conta escolhida e já puxa as cobranças dele. */
export async function linkAsaasNow(asaasId: string, accountId: number): Promise<({ ok: true } & AsaasSyncResult) | { ok: false; error: string }> {
  try {
    await finMe();
    if (!/^cus_\w+$/.test(asaasId) || !Number.isInteger(accountId) || accountId <= 0) return { ok: false, error: 'Escolha o cliente.' };
    if (!(await linkAsaasCustomer(asaasId, accountId))) return { ok: false, error: 'Este cliente já está ligado a outro cadastro do Asaas.' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Não foi possível ligar o cliente.' };
  }
  return syncAsaasNow();
}
