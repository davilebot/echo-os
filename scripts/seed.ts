/*
 * Dois modos:
 * `npm run db:seed` recria a base de demonstração do zero (nomes, CNPJs e valores fictícios).
 * `SEED_MODE=base` (o `npm run db:setup`, que o container roda ao subir) só configura um
 * banco vazio: papéis, times, listas, serviços com rotinas, cadastros do financeiro e o
 * primeiro acesso da diretoria (ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD). Se o banco já
 * estiver configurado, não mexe em nada.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';

import * as s from '../src/db/schema';
import { REGIONS, UFS } from '../src/lib/estados';
import { SYSTEM_LISTS } from '../src/lib/lists';
import { advanceRoutine, provisionItem } from '../src/lib/routine-engine';

const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const db = drizzle(sql, { schema: s });

const today = new Date();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (offset: number): string => {
  const d = new Date(today);
  d.setDate(d.getDate() + offset);
  return iso(d);
};
const at = (offset: number, hour = 10) => {
  const d = new Date(today);
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d;
};

/** Texto do editor: parágrafos com menções opcionais. */
type Inline = string | { mention: string; label: string };
const p = (...parts: Inline[]) => ({
  type: 'paragraph',
  content: parts.map((part) => (typeof part === 'string' ? { type: 'text', text: part } : { type: 'mention', attrs: { id: part.mention, label: part.label } })),
});
const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const ul = (...items: string[]) => ({ type: 'bulletList', content: items.map((text) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })) });
const todo = (...items: Array<[string, boolean]>) => ({
  type: 'taskList',
  content: items.map(([text, checked]) => ({ type: 'taskItem', attrs: { checked }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })),
});
const doc = (...content: unknown[]): s.Doc => ({ type: 'doc', content });

const BASE = process.env.SEED_MODE === 'base';

async function main() {
  if (BASE) {
    const [{ n }] = await sql`select count(*)::int as n from roles`;
    if (n > 0) {
      console.log('Banco já configurado. Nada a fazer.');
      return sql.end();
    }
    const missing = ['ADMIN_NAME', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'].filter((k) => !process.env[k]?.trim());
    if (missing.length) throw new Error(`Faltam variáveis para criar o primeiro acesso: ${missing.join(', ')}`);
    if (process.env.ADMIN_PASSWORD!.length < 10) throw new Error('ADMIN_PASSWORD precisa ter pelo menos 10 caracteres.');
  } else await sql.unsafe(`do $$ declare r record; begin
    for r in (select tablename from pg_tables where schemaname = 'public') loop
      execute 'truncate table ' || quote_ident(r.tablename) || ' restart identity cascade';
    end loop; end $$;`);

  /* Papéis e permissões */
  const [diretoria, gestor, comercial] = await db
    .insert(s.roles)
    .values([
      { key: 'diretoria', name: 'Diretoria' },
      { key: 'gestor', name: 'Gestor de carteira' },
      { key: 'comercial', name: 'Comercial' },
    ])
    .returning();
  const allow = (roleId: number, resource: string, actions: string[], scope: string) =>
    actions.map((action) => ({ roleId, resource, action, scope }) as typeof s.permissions.$inferInsert);
  await db.insert(s.permissions).values([
    ...['conta', 'contrato', 'financeiro', 'conhecimento', 'configuracao', 'tarefa'].flatMap((r) => allow(diretoria.id, r, ['ver', 'criar', 'editar', 'aprovar'], 'tudo')),
    ...allow(gestor.id, 'conta', ['ver'], 'subordinados'),
    ...allow(gestor.id, 'conta', ['editar'], 'subordinados'),
    ...allow(gestor.id, 'contrato', ['ver'], 'proprio'),
    ...allow(gestor.id, 'tarefa', ['ver', 'criar', 'editar'], 'proprio'),
    ...allow(gestor.id, 'conhecimento', ['ver', 'criar', 'editar'], 'departamento'),
    ...allow(comercial.id, 'conta', ['ver', 'criar'], 'proprio'),
    ...allow(comercial.id, 'contrato', ['ver', 'criar'], 'proprio'),
  ]);

  const [dDir, dOp, dCom, dFin] = await db
    .insert(s.departments)
    .values([{ name: 'Diretoria' }, { name: 'Operação' }, { name: 'Comercial' }, { name: 'Financeiro' }])
    .returning();

  const hash = await bcrypt.hash(BASE ? process.env.ADMIN_PASSWORD! : (process.env.SEED_PASSWORD ?? 'echoos-demo-2026'), 10);
  const [davi, luiz, carla, rafael] = await db
    .insert(s.people)
    .values(
      BASE
        ? [{ name: process.env.ADMIN_NAME!.trim(), email: process.env.ADMIN_EMAIL!.trim().toLowerCase(), passwordHash: hash, roleId: diretoria.id }]
        : [
            { name: 'Davi', email: 'davi@demo.echoos', passwordHash: hash, roleId: diretoria.id },
            { name: 'Luiz Andrade', email: 'luiz@demo.echoos', passwordHash: hash, roleId: gestor.id },
            { name: 'Carla Mendes', email: 'carla@demo.echoos', passwordHash: hash, roleId: gestor.id },
            { name: 'Rafael Lima', email: 'rafael@demo.echoos', passwordHash: hash, roleId: comercial.id },
          ],
    )
    .returning();
  await db.insert(s.memberships).values(
    BASE
      ? [{ personId: davi.id, departmentId: dDir.id, title: 'Diretoria' }]
      : [
          { personId: davi.id, departmentId: dDir.id, title: 'Diretor' },
          { personId: luiz.id, departmentId: dOp.id, title: 'Gestor de carteira', supervisorId: davi.id },
          { personId: carla.id, departmentId: dOp.id, title: 'Especialista em treinamento', supervisorId: davi.id },
          { personId: rafael.id, departmentId: dCom.id, title: 'Executivo comercial', supervisorId: davi.id },
        ],
  );
  void dFin;

  /* Taxonomias: primeiro as listas, depois os valores de cada uma */
  await db.insert(s.taxonomies).values(SYSTEM_LISTS.map(({ key, name, description }, position) => ({ key, name, description, system: true, position }))).onConflictDoNothing();
  const tax = async (taxonomy: s.TaxonomyKey, labels: string[]) =>
    Object.fromEntries((await db.insert(s.taxonomyValues).values(labels.map((label, position) => ({ taxonomy, label, position }))).returning()).map((row) => [row.label, row.id]));
  const seg = await tax('segmento', ['Tecnologia B2B', 'Software para empresas', 'Indústria', 'Serviços profissionais', 'Varejo ao consumidor', 'Saúde', 'Logística', 'Educação']);
  // Regiões e Estados: a migração 0011 já cria num banco vazio, então aqui só completa o que faltar.
  await db.insert(s.taxonomyValues).values(REGIONS.map((label, position) => ({ taxonomy: 'regiao', label, position }))).onConflictDoNothing();
  const reg = Object.fromEntries((await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.taxonomy, 'regiao'))).map((r) => [r.label, r.id]));
  await db.insert(s.taxonomyValues).values(UFS.map(([uf, name, region], position) => ({ taxonomy: 'estado', label: uf, description: name, aliases: [name], position, attrs: { regiao: reg[region] } }))).onConflictDoNothing();
  const est = Object.fromEntries((await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.taxonomy, 'estado'))).map((r) => [r.label, r.id]));
  await db.update(s.taxonomies).set({ fields: [{ key: 'regiao', label: 'Região', type: 'lista', list: 'regiao' }] }).where(eq(s.taxonomies.key, 'estado'));
  const size = await tax('porte', ['1 a 10', '11 a 50', '51 a 200', '201 a 1000', 'Mais de 1000']);
  const cargo = await tax('cargo', ['Diretor comercial', 'Gerente de vendas', 'Head de vendas', 'CEO', 'Gerente de marketing']);
  const area = await tax('area', ['Comercial', 'Marketing', 'Diretoria']);
  const sen = await tax('senioridade', ['Diretoria', 'Gerência', 'Coordenação']);
  const health = await tax('motivo_saude', ['Atraso de entrega', 'Insatisfação', 'Inadimplência', 'Troca de interlocutor', 'Fim de contrato']);
  const itype = await tax('tipo_interacao', ['Reunião', 'Ligação', 'Email', 'Mensagem', 'Visita', 'Nota']);
  await tax('motivo_bloqueio', ['Aguardando aprovação do cliente', 'Aguardando dados do cliente', 'Aguardando aprovação interna', 'Ferramenta fora do ar']);
  const origin = await tax('origem_conta', ['Indicação', 'Outbound', 'Inbound', 'Evento']);
  await tax('tema_treinamento', ['Prospecção por telefone', 'Cadências', 'Qualificação', 'Negociação']);
  await tax('motivo_encerramento', ['Preço', 'Resultado abaixo do esperado', 'Mudança de estratégia do cliente', 'Encerramento da empresa']);
  const reject = await tax('motivo_rejeicao', ['Fora do ICP', 'Duplicada', 'Na base de exclusão', 'Dados incompletos']);
  // Mesma estrutura que a migração 0004 dá a um banco que já existia.
  await db.update(s.taxonomies).set({ nested: true }).where(inArray(s.taxonomies.key, ['segmento', 'area']));
  await db.update(s.taxonomies).set({ fields: [{ key: 'area', label: 'Área', type: 'lista', list: 'area' }, { key: 'senioridade', label: 'Senioridade', type: 'lista', list: 'senioridade' }] }).where(eq(s.taxonomies.key, 'cargo'));
  const cargoAttrs: Record<string, [string, string]> = { 'Diretor comercial': ['Comercial', 'Diretoria'], 'Gerente de vendas': ['Comercial', 'Gerência'], 'Head de vendas': ['Comercial', 'Diretoria'], CEO: ['Diretoria', 'Diretoria'], 'Gerente de marketing': ['Marketing', 'Gerência'] };
  for (const [label, [a, sn]] of Object.entries(cargoAttrs)) await db.update(s.taxonomyValues).set({ attrs: { area: area[a], senioridade: sen[sn] } }).where(eq(s.taxonomyValues.id, cargo[label]));
  await db.update(s.taxonomyValues).set({ aliases: ['Dir. Comercial', 'Diretor de vendas'] }).where(eq(s.taxonomyValues.id, cargo['Diretor comercial']));
  void health;

  /* Catálogo */
  const [dtList, dtSession, dtCand] = await db
    .insert(s.deliveryTypes)
    .values([
      { name: 'Lista de empresas', unit: 'empresas', requiresIcp: true, requiresReview: true, tracksItems: true },
      { name: 'Sessão de treinamento', unit: 'sessões' },
      { name: 'Candidatos apresentados', unit: 'candidatos', requiresReview: true },
    ])
    .returning();
  const [svLeads, svTalent, svTrein, svSaas] = await db
    .insert(s.services)
    .values([
      { name: 'Geração de Leads / Inteligência Comercial', shortName: 'Leads', departmentId: dOp.id, billingDefault: 'mensal', deliveryTypeId: dtList.id },
      { name: 'Talent / Recrutamento & Onboarding', shortName: 'Talent', departmentId: dOp.id, billingDefault: 'contratacao', deliveryTypeId: dtCand.id },
      { name: 'Treinamento e Acompanhamento', shortName: 'Treinamento', departmentId: dOp.id, billingDefault: 'mensal', deliveryTypeId: dtSession.id },
      { name: 'Sales Engagement (SaaS)', shortName: 'Sales Engagement', departmentId: dOp.id, billingDefault: 'mensal' },
    ])
    .returning();
  void svTalent;
  void svSaas;

  const [scheme] = await db.insert(s.statusSchemes).values({ name: 'Padrão da Echo' }).returning();
  const st = Object.fromEntries(
    (
      await db
        .insert(s.statuses)
        .values([
          { schemeId: scheme.id, name: 'A fazer', category: 'a_fazer', position: 0 },
          { schemeId: scheme.id, name: 'Em andamento', category: 'em_andamento', position: 1 },
          { schemeId: scheme.id, name: 'Aguardando cliente', category: 'bloqueado', position: 2 },
          { schemeId: scheme.id, name: 'Concluída', category: 'concluido', position: 3 },
          { schemeId: scheme.id, name: 'Cancelada', category: 'cancelado', position: 4 },
        ])
        .returning()
    ).map((row) => [row.name, row.id]),
  );
  const pr = Object.fromEntries(
    (
      await db
        .insert(s.priorities)
        .values([
          { name: 'Baixa', tone: 'gray', position: 0 },
          { name: 'Normal', tone: 'gray', position: 1 },
          { name: 'Alta', tone: 'amber', position: 2 },
          { name: 'Urgente', tone: 'red', position: 3 },
        ])
        .returning()
    ).map((row) => [row.name, row.id]),
  );
  const tt = Object.fromEntries(
    (
      await db
        .insert(s.taskTypes)
        .values([
          { name: 'Tarefa', key: 'tarefa', icon: 'tarefa', schemeId: scheme.id },
          { name: 'Reunião', icon: 'reuniao', schemeId: scheme.id },
          { name: 'Entrega de lista', icon: 'envios', schemeId: scheme.id, requiresEvidence: true, deliveryTypeId: dtList.id },
          { name: 'Sessão de treinamento', icon: 'pessoas', schemeId: scheme.id, deliveryTypeId: dtSession.id },
          { name: 'Contato com o cliente', icon: 'conversas', schemeId: scheme.id },
          { name: 'Decisão', key: 'decisao', icon: 'setas', schemeId: scheme.id },
        ])
        .returning()
    ).map((row) => [row.name, row.id]),
  );

  /* Espaços */
  const [spLeads, spTrein, spInterno] = await db
    .insert(s.spaces)
    .values([
      { name: 'Leads', departmentId: dOp.id, position: 0 },
      { name: 'Treinamento', departmentId: dOp.id, position: 1 },
      { name: 'Interno', departmentId: dDir.id, position: 2 },
    ])
    .returning();

  await db.update(s.services).set({ spaceId: spLeads.id }).where(eq(s.services.id, svLeads.id));
  await db.update(s.services).set({ spaceId: spTrein.id }).where(eq(s.services.id, svTrein.id));

  /* Conhecimento: ambientes e páginas de processo */
  const [envEquipe, envOp, envDavi, envLuiz] = await db
    .insert(s.environments)
    .values([
      { name: 'Echo', kind: 'empresa' },
      { name: 'Operação', kind: 'departamento', departmentId: dOp.id },
      { name: 'Pessoal', kind: 'pessoal', ownerId: davi.id },
      ...(BASE ? [] : [{ name: 'Pessoal', kind: 'pessoal' as const, ownerId: luiz.id }]),
    ])
    .returning();
  void envDavi;

  /* Processo de kickoff (página que a rotina usa como instrução) */
  const [kickProc] = await db
    .insert(s.pages)
    .values({
      environmentId: envOp.id,
      title: 'Processo de kickoff',
      icon: 'reuniao',
      kind: 'processo',
      ownerId: davi.id,
      content: doc(
        h(2, 'Antes da reunião'),
        ul('Ler a passagem do Comercial na página do cliente.', 'Confirmar quem aprova o ICP do lado do cliente.', 'Preparar a pauta a partir do modelo de ata de kickoff.'),
        h(2, 'Na reunião'),
        ul('Conferir serviços e volume contratados.', 'Combinar a data da primeira entrega.', 'Registrar a ata e transformar os combinados em tarefas.'),
      ),
    })
    .returning();

  /* Rotinas dos serviços: a do responsável e, quando faz sentido, a do gestor dele */
  type StepIn = { kind?: s.StepKind; type?: string; title: string; delay: number; jump?: number; waitFor?: string; icp?: 'montar' | 'aprovar'; ends?: boolean; parallel?: boolean; checklist?: Array<{ text: string; required: boolean }>; page?: number };
  const routine = async (serviceId: number, audience: s.RoutineAudience, name: string, list: StepIn[]) => {
    const [r] = await db.insert(s.projectTemplates).values({ serviceId, audience, name }).returning();
    const rows = await db
      .insert(s.templateSteps)
      .values(list.map((st, position) => ({ templateId: r.id, position, kind: st.kind ?? 'passo', taskTypeId: st.kind === 'repetir' ? null : tt[st.kind === 'decisao' ? 'Decisão' : st.type ?? 'Tarefa'], title: st.title, delayDays: st.delay, endsOnboarding: st.ends ?? false, parallel: st.parallel ?? false, checklist: st.checklist ?? [], instructionsPageId: st.page ?? null, icpRole: st.icp ?? null })))
      .returning();
    for (const [i, st] of list.entries()) if (st.jump !== undefined) await db.update(s.templateSteps).set({ jumpToStepId: rows[st.jump].id }).where(eq(s.templateSteps.id, rows[i].id));
    for (const [i, st] of list.entries()) {
      if (!st.waitFor) continue;
      const [w] = await db.select({ id: s.templateSteps.id }).from(s.templateSteps).innerJoin(s.projectTemplates, eq(s.projectTemplates.id, s.templateSteps.templateId)).where(and(eq(s.projectTemplates.serviceId, serviceId), eq(s.templateSteps.title, st.waitFor)));
      await db.update(s.templateSteps).set({ waitForStepId: w.id }).where(eq(s.templateSteps.id, rows[i].id));
    }
    return r;
  };
  await routine(svLeads.id, 'responsavel', 'Ciclo de Leads', [
    { type: 'Reunião', title: 'Fazer o kickoff com o cliente', delay: 3, page: kickProc.id, checklist: [{ text: 'Conferir serviços e volume com o cliente', required: true }, { text: 'Identificar quem aprova o ICP', required: false }, { text: 'Enviar convite da reunião', required: true }] },
    { title: 'Montar o ICP e mandar para aprovação', delay: 2, icp: 'montar' },
    { kind: 'decisao', title: 'O cliente aprovou o ICP?', delay: 2, jump: 1, icp: 'aprovar' },
    { type: 'Entrega de lista', title: 'Entregar a lista do ciclo', delay: 7, checklist: [{ text: 'Conferir amostra de 20 empresas', required: true }, { text: 'Remover empresas da base de exclusão', required: true }] },
    { type: 'Contato com o cliente', title: 'Perguntar se deu tudo certo com a lista', delay: 2 },
    { type: 'Contato com o cliente', title: 'Recolher o feedback da lista', delay: 3, ends: true },
    { kind: 'decisao', title: 'A lista precisa de ajuste?', delay: 1, jump: 8 },
    { title: 'Ajustar a lista', delay: 3 },
    { kind: 'repetir', title: 'Próximo ciclo', delay: 20, jump: 3 },
  ]);
  await routine(svLeads.id, 'gestor', 'Acompanhamento do gestor · Leads', [
    { title: 'Conferir se o kickoff aconteceu', delay: 5 },
    { title: 'Revisar a primeira entrega com o responsável', delay: 2, waitFor: 'Entregar a lista do ciclo' },
    { kind: 'decisao', title: 'Precisa intervir na conta?', delay: 20, jump: 4 },
    { type: 'Reunião', title: 'Conversar com o responsável sobre a conta', delay: 2 },
    { kind: 'repetir', title: 'Próximo ciclo', delay: 10, jump: 2 },
  ]);
  await routine(svTrein.id, 'responsavel', 'Sessões de treinamento', [
    { type: 'Reunião', title: 'Preparar a pauta com o cliente', delay: 2 },
    { type: 'Sessão de treinamento', title: 'Realizar a sessão de treinamento', delay: 5, ends: true },
    { title: 'Enviar o material da sessão', delay: 1, parallel: true },
    { type: 'Contato com o cliente', title: 'Perguntar se a sessão ajudou', delay: 7 },
    { kind: 'decisao', title: 'Vai ter nova sessão?', delay: 3 },
    { kind: 'repetir', title: 'Próxima sessão', delay: 7, jump: 0 },
  ]);

  /* Financeiro: cadastros iniciais, recorrências e um ano de histórico fictício */
  const cat = async (name: string, kind: 'receita' | 'despesa', position: number, extra: Partial<typeof s.finCategories.$inferInsert> = {}) =>
    (await db.insert(s.finCategories).values({ name, kind, position, ...extra }).returning())[0];
  const catRec = await cat('Serviços recorrentes', 'receita', 0);
  await cat('Projetos avulsos', 'receita', 1);
  const catOutras = await cat('Outras receitas', 'receita', 2);
  const gPessoas = await cat('Pessoas', 'despesa', 0);
  const catPro = await cat('Pró labore e salários', 'despesa', 0, { parentId: gPessoas.id, nature: 'fixa' });
  const catFree = await cat('Freelancers', 'despesa', 1, { parentId: gPessoas.id, nature: 'variavel' });
  const gFerr = await cat('Ferramentas e dados', 'despesa', 1);
  const catSoft = await cat('Assinaturas de software', 'despesa', 0, { parentId: gFerr.id, nature: 'fixa' });
  const catDados = await cat('Dados e enriquecimento', 'despesa', 1, { parentId: gFerr.id, nature: 'variavel' });
  const gEsc = await cat('Escritório', 'despesa', 2);
  const catEsc = await cat('Aluguel e coworking', 'despesa', 0, { parentId: gEsc.id, nature: 'fixa' });
  const gImp = await cat('Impostos e taxas', 'despesa', 3);
  const catImp = await cat('Impostos sobre faturamento', 'despesa', 0, { parentId: gImp.id, nature: 'variavel', isTax: true });
  const catTaxa = await cat('Taxas de cobrança', 'despesa', 1, { parentId: gImp.id, nature: 'variavel' });
  const gAdm = await cat('Administrativo', 'despesa', 4);
  const catCont = await cat('Contabilidade e jurídico', 'despesa', 0, { parentId: gAdm.id, nature: 'fixa' });
  await cat('Marketing', 'despesa', 5, { nature: 'variavel' });

  const firstOfYearAgo = (() => {
    const d = new Date(today.getFullYear(), today.getMonth() - 11, 1);
    return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1)));
  })();
  const openingOn = BASE ? iso(today) : firstOfYearAgo;
  const [banco, asaas, cartao] = await db
    .insert(s.finAccounts)
    .values([
      { name: 'Conta corrente', kind: 'banco', openingCents: BASE ? 0 : 9_000_00, openingOn, position: 0 },
      { name: 'Asaas', kind: 'asaas', openingCents: 0, openingOn, position: 1 },
      { name: 'Cartão da empresa', kind: 'cartao', openingCents: 0, openingOn, closingDay: 25, dueDay: 5, position: 2 },
    ])
    .returning();
  const [ccLeads, , ccEstrutura] = await db
    .insert(s.costCenters)
    .values([
      { name: 'Leads', kind: 'servico', serviceId: svLeads.id },
      { name: 'Treinamento', kind: 'servico', serviceId: svTrein.id },
      { name: 'Estrutura', kind: 'estrutura' },
    ])
    .returning();
  if (BASE) {
    console.log(`Banco configurado. Entre com ${davi.email} e a senha de ADMIN_PASSWORD, e troque a senha em Minha conta.`);
    return sql.end();
  }

  /* Organizações: clientes e empresas entregues como lead */
  const cnpj = (n: number) => String(10_000_000_000_000 + n * 7_919_311).slice(0, 14);
  const [orgHorizonte, orgAurora] = await db
    .insert(s.organizations)
    .values([
      { cnpj: '12345678000190', legalName: 'Horizonte Estúdio de Design Ltda.', tradeName: 'Horizonte Estúdio', segmentId: seg['Serviços profissionais'], sizeId: size['11 a 50'], city: 'Curitiba', uf: 'PR', site: 'horizonte.exemplo' },
      { cnpj: '98765432000110', legalName: 'Aurora Comercial S.A.', tradeName: 'Aurora Comercial', segmentId: seg['Tecnologia B2B'], sizeId: size['51 a 200'], city: 'São Paulo', uf: 'SP', site: 'aurora.exemplo' },
    ])
    .returning();
  const leadNames = [
    'Nuvem de Cedro', 'Pátio Digital', 'Rota Sete Sistemas', 'Lince Analytics', 'Quarto Bit', 'Faro Dados', 'Trilha ERP', 'Vértice Cloud', 'Maré Software', 'Ipê Tecnologia',
    'Brisa CRM', 'Cume Labs', 'Lótus Gestão', 'Prisma Fiscal', 'Âncora TI', 'Garoa Apps', 'Tucano Pay', 'Serra Logística Tech', 'Cais Integrações', 'Jardim SaaS',
    'Farol Vendas', 'Orla Sistemas', 'Ponte Comercial', 'Cardume RH', 'Rede Norte', 'Baobá Dados', 'Areia Fina Software', 'Coral Automação', 'Raiz Contábil', 'Planalto Tech',
  ];
  const leads = await db
    .insert(s.organizations)
    .values(leadNames.map((name, i) => ({ cnpj: cnpj(i + 1), tradeName: `${name} (fictícia)`, segmentId: i % 3 === 0 ? seg['Software para empresas'] : seg['Tecnologia B2B'], sizeId: [size['11 a 50'], size['51 a 200'], size['201 a 1000']][i % 3], uf: ['SP', 'PR', 'SC', 'RS', 'MG'][i % 5] })))
    .returning();

  const contactsRows = await db
    .insert(s.contacts)
    .values([
      { organizationId: orgHorizonte.id, name: 'Marina Duarte', title: 'Sócia diretora', titleId: cargo['CEO'], email: 'marina@horizonte.exemplo', phone: '(41) 99999-0101' },
      { organizationId: orgHorizonte.id, name: 'Bruno Teles', title: 'Coordenador comercial', email: 'bruno@horizonte.exemplo', phone: '(41) 99999-0102' },
      { organizationId: orgHorizonte.id, name: 'Paula Freitas', title: 'Financeiro', email: 'financeiro@horizonte.exemplo' },
      { organizationId: orgAurora.id, name: 'Henrique Sato', title: 'Head de vendas', titleId: cargo['Head de vendas'], email: 'henrique@aurora.exemplo', phone: '(11) 98888-0201' },
      { organizationId: orgAurora.id, name: 'Lia Campos', title: 'Analista de marketing', email: 'lia@aurora.exemplo' },
    ])
    .returning();
  const [marina, bruno, paula, henrique, lia] = contactsRows;

  /* Contas */
  const [accH, accA] = await db
    .insert(s.accounts)
    .values([
      { organizationId: orgHorizonte.id, ownerId: luiz.id, originId: origin['Indicação'], soldById: rafael.id },
      { organizationId: orgAurora.id, ownerId: luiz.id, originId: origin['Outbound'], soldById: rafael.id },
    ])
    .returning();
  await db.insert(s.accountContacts).values([
    { accountId: accH.id, contactId: marina.id, roles: ['decisor', 'aprovador_icp'], primary: true },
    { accountId: accH.id, contactId: bruno.id, roles: ['operacional'] },
    { accountId: accH.id, contactId: paula.id, roles: ['financeiro'] },
    { accountId: accA.id, contactId: henrique.id, roles: ['decisor', 'aprovador_icp'], primary: true },
    { accountId: accA.id, contactId: lia.id, roles: ['operacional'] },
  ]);

  /* Contratos e itens: o valor mora no item */
  const [ctH, ctA] = await db
    .insert(s.contracts)
    .values([
      { accountId: accH.id, title: 'Leads e Treinamento', signedOn: day(-6), startOn: day(-6), endOn: day(359), loyaltyMonths: 6, autoRenew: true, adjustIndex: 'IPCA', adjustMonth: 12, billingDay: 10, soldById: rafael.id, documentUrl: 'https://drive.exemplo/horizonte/contrato.pdf' },
      { accountId: accA.id, title: 'Leads recorrente', signedOn: day(-75), startOn: day(-75), endOn: day(20), loyaltyMonths: 3, autoRenew: false, adjustIndex: 'IGPM', billingDay: 5, soldById: rafael.id },
    ])
    .returning();
  const [itHLeads, itHTrein, itALeads] = await db
    .insert(s.contractItems)
    .values([
      { contractId: ctH.id, serviceId: svLeads.id, billing: 'mensal', amountCents: 1_200_00, volumePerCycle: 100, startOn: day(-6), phase: 'onboarding' },
      { contractId: ctH.id, serviceId: svTrein.id, billing: 'mensal', amountCents: 600_00, startOn: day(-6), phase: 'onboarding' },
      { contractId: ctA.id, serviceId: svLeads.id, billing: 'mensal', amountCents: 3_000_00, volumePerCycle: 100, startOn: day(-75), phase: 'ongoing' },
    ])
    .returning();
  await db.insert(s.contractChanges).values({ contractId: ctA.id, itemId: itALeads.id, kind: 'reajuste', effectiveOn: day(-15), beforeCents: 2_800_00, afterCents: 3_000_00, note: 'Reajuste combinado na renovação do escopo.', authorId: davi.id });

  /* Projetos e tarefas: nascem pelo mesmo motor das telas (o serviço entrou no contrato, a rotina começa) */
  const pjHLeads = (await provisionItem(db, itHLeads.id, davi.id, luiz.id)).projectId;
  // Treinamento da Horizonte com outra pessoa: o responsável é por serviço, não pela conta.
  const pjHTrein = (await provisionItem(db, itHTrein.id, davi.id, carla.id)).projectId;
  const pjALeads = (await provisionItem(db, itALeads.id, davi.id, luiz.id)).projectId;
  const [pjInterno] = await db.insert(s.projects).values({ spaceId: spInterno.id, name: 'Implantação do EchoOS', ownerId: davi.id, startOn: day(-10) }).returning();

  /** A próxima tarefa aberta de uma rotina do projeto. */
  const nextOpen = async (projectId: number, audience: s.RoutineAudience) => {
    const [row] = await db
      .select({ id: s.tasks.id })
      .from(s.tasks)
      .innerJoin(s.statuses, eq(s.statuses.id, s.tasks.statusId))
      .innerJoin(s.templateSteps, eq(s.templateSteps.id, s.tasks.templateStepId))
      .innerJoin(s.projectTemplates, eq(s.projectTemplates.id, s.templateSteps.templateId))
      .where(and(eq(s.tasks.projectId, projectId), eq(s.projectTemplates.audience, audience), inArray(s.statuses.category, ['a_fazer', 'em_andamento', 'bloqueado'])))
      .orderBy(asc(s.tasks.id))
      .limit(1);
    return row.id;
  };
  /** Conclui como a tela concluiria, mas numa data do passado, para a história da conta. */
  const finish = async (projectId: number, audience: s.RoutineAudience, when: number, answer?: 'sim' | 'nao') => {
    const id = await nextOpen(projectId, audience);
    const [t] = await db.update(s.tasks).set({ statusId: st['Concluída'], completedAt: at(when), completedById: luiz.id, answer: answer ?? null }).where(eq(s.tasks.id, id)).returning();
    await db.update(s.checklistItems).set({ doneAt: at(when), doneById: t.assigneeId }).where(eq(s.checklistItems.taskId, id));
    const next = await db.select().from(s.taskDependencies).where(eq(s.taskDependencies.beforeId, id));
    for (const d of next) await db.update(s.tasks).set({ dueOn: day(when + d.lagDays), startOn: day(when) }).where(eq(s.tasks.id, d.afterId));
    await advanceRoutine(db, id, davi.id, day(when));
  };
  // Aurora: dois ciclos rodados; no segundo o cliente não pediu ajuste.
  for (const [when, answer] of [[-72], [-70], [-68, 'sim'], [-60], [-58], [-55], [-54, 'sim'], [-51], [-28], [-26], [-23], [-22, 'nao']] as Array<[number, ('sim' | 'nao')?]>) await finish(pjALeads, 'responsavel', when, answer);
  for (const [when, answer] of [[-68], [-60], [-40, 'nao'], [-12, 'nao']] as Array<[number, ('sim' | 'nao')?]>) await finish(pjALeads, 'gestor', when, answer);

  const kickoffId = await nextOpen(pjHLeads, 'responsavel');
  await db.update(s.tasks).set({ statusId: st['Em andamento'], priorityId: pr['Alta'], description: doc(p('Combinar a data do kickoff, conferir o que foi contratado e descobrir quem aprova o ICP. Procedimento: ', { mention: `pagina:${kickProc.id}`, label: 'Processo de kickoff' }, '.')) }).where(eq(s.tasks.id, kickoffId));
  await db.update(s.checklistItems).set({ doneAt: at(-1), doneById: luiz.id }).where(and(eq(s.checklistItems.taskId, kickoffId), eq(s.checklistItems.position, 0)));
  await db.update(s.tasks).set({ priorityId: pr['Alta'] }).where(eq(s.tasks.id, await nextOpen(pjHTrein, 'responsavel')));
  const auroraDeliveryId = await nextOpen(pjALeads, 'responsavel');
  await db.update(s.tasks).set({ statusId: st['Em andamento'], priorityId: pr['Alta'], dueOn: day(1), title: 'Entregar a lista do ciclo · dezembro' }).where(eq(s.tasks.id, auroraDeliveryId));
  await db.update(s.checklistItems).set({ doneAt: at(0, 9), doneById: luiz.id }).where(and(eq(s.checklistItems.taskId, auroraDeliveryId), eq(s.checklistItems.position, 0)));

  // Fora da rotina: o que aparece no dia a dia.
  type T = typeof s.tasks.$inferInsert;
  const task = (t: Partial<T> & Pick<T, 'projectId' | 'typeId' | 'title' | 'statusId'>): T => ({ priorityId: pr['Normal'], assigneeId: luiz.id, createdById: luiz.id, origin: 'pessoa', ...t });
  const [exclusion, renewal] = await db
    .insert(s.tasks)
    .values([
      task({ projectId: pjHLeads, typeId: tt['Tarefa'], title: 'Pedir a base de exclusão atualizada', statusId: st['Aguardando cliente'], dueOn: day(0), rank: 50 }),
      task({ projectId: pjALeads, typeId: tt['Reunião'], title: 'Reunião de renovação com o Henrique', statusId: st['A fazer'], priorityId: pr['Urgente'], assigneeId: davi.id, dueOn: day(2), rank: 50 }),
      task({ projectId: pjInterno.id, typeId: tt['Tarefa'], title: 'Revisar as rotinas dos serviços com o time', statusId: st['Em andamento'], assigneeId: davi.id, createdById: davi.id, dueOn: day(4), rank: 0 }),
    ])
    .returning();
  const [kickoff] = await db.select().from(s.tasks).where(eq(s.tasks.id, kickoffId));
  const [auroraDelivery] = await db.select().from(s.tasks).where(eq(s.tasks.id, auroraDeliveryId));
  await db.insert(s.taskBlocks).values({ taskId: exclusion.id, reasonId: (await db.query.taxonomyValues.findFirst({ where: (t, { eq: e }) => e(t.label, 'Aguardando dados do cliente') }))!.id, waitingOn: 'cliente', note: 'Bruno ficou de mandar a planilha atualizada.', openedById: luiz.id, openedAt: at(-2) });
  await db.insert(s.comments).values([
    { entityType: 'tarefa', entityId: kickoff.id, authorId: luiz.id, body: 'Marina pediu para fazer quinta às 10h. Mandei o convite para ela e para o Bruno.', createdAt: at(-1, 15) },
    { entityType: 'tarefa', entityId: kickoff.id, authorId: davi.id, body: 'Boa. Leva o modelo de ata de kickoff e já sai com a data da primeira lista.', createdAt: at(-1, 16) },
    { entityType: 'tarefa', entityId: auroraDelivery.id, authorId: luiz.id, body: 'Segunda parcial pronta, falta a conferência interna.', createdAt: at(0, 9) },
  ]);
  const created = await db.select().from(s.tasks);

  /* ICP estruturado da Horizonte */
  const [icpH] = await db.insert(s.icpVersions).values({ accountId: accH.id, number: 1, status: 'vigente', effectiveOn: day(-2), approvedByContactId: marina.id, approvedOn: day(-2), evidenceUrl: 'https://drive.exemplo/horizonte/aprovacao-icp.pdf', reason: 'Primeira versão, combinada na venda.', grayArea: 'Se a oferta B2B for secundária, encaminhar para revisão.', contactsPerCompany: 2, createdById: luiz.id }).returning();
  await db.insert(s.icpCriteria).values([
    { versionId: icpH.id, dimension: 'segmento', operator: 'incluir', valueId: seg['Indústria'] },
    { versionId: icpH.id, dimension: 'segmento', operator: 'incluir', valueId: seg['Software para empresas'] },
    { versionId: icpH.id, dimension: 'segmento', operator: 'excluir', valueId: seg['Varejo ao consumidor'] },
    { versionId: icpH.id, dimension: 'regiao', operator: 'incluir', valueId: reg['Sul'] },
    { versionId: icpH.id, dimension: 'estado', operator: 'incluir', valueId: est['SP'] },
    { versionId: icpH.id, dimension: 'porte', operator: 'incluir', valueId: size['11 a 50'] },
    { versionId: icpH.id, dimension: 'porte', operator: 'incluir', valueId: size['51 a 200'] },
    { versionId: icpH.id, dimension: 'cargo', operator: 'incluir', valueId: cargo['Diretor comercial'] },
    { versionId: icpH.id, dimension: 'cargo', operator: 'incluir', valueId: cargo['CEO'] },
    { versionId: icpH.id, dimension: 'area', operator: 'incluir', valueId: area['Comercial'] },
    { versionId: icpH.id, dimension: 'senioridade', operator: 'incluir', valueId: sen['Diretoria'] },
  ]);
  const [icpA] = await db.insert(s.icpVersions).values({ accountId: accA.id, number: 2, status: 'vigente', effectiveOn: day(-40), approvedByContactId: henrique.id, approvedOn: day(-41), reason: 'Inclusão de logística e saúde.', contactsPerCompany: 3, createdById: luiz.id }).returning();
  await db.insert(s.icpCriteria).values([
    { versionId: icpA.id, dimension: 'segmento', operator: 'incluir', valueId: seg['Tecnologia B2B'] },
    { versionId: icpA.id, dimension: 'segmento', operator: 'incluir', valueId: seg['Software para empresas'] },
    { versionId: icpA.id, dimension: 'porte', operator: 'incluir', valueId: size['51 a 200'] },
    { versionId: icpA.id, dimension: 'porte', operator: 'incluir', valueId: size['201 a 1000'] },
    { versionId: icpA.id, dimension: 'cargo', operator: 'incluir', valueId: cargo['Head de vendas'] },
  ]);

  /* Entregas da Aurora com as empresas (CNPJ). Uma já tinha ido na parcial anterior. */
  const [d1, d2] = await db
    .insert(s.deliveries)
    .values([
      { taskId: auroraDelivery.id, contractItemId: itALeads.id, typeId: dtList.id, icpVersionId: icpA.id, deliveredOn: day(-6), deliveredById: luiz.id, link: 'https://drive.exemplo/aurora/dez-parcial-1.xlsx' },
      { taskId: auroraDelivery.id, contractItemId: itALeads.id, typeId: dtList.id, icpVersionId: icpA.id, deliveredOn: day(-1), deliveredById: luiz.id, link: 'https://drive.exemplo/aurora/dez-parcial-2.xlsx' },
    ])
    .returning();
  await db.insert(s.deliveredItems).values([
    ...leads.slice(0, 18).map((org, i) => ({ deliveryId: d1.id, organizationId: org.id, status: (i === 4 ? 'rejeitado' : 'aprovado') as 'rejeitado' | 'aprovado', reasonId: i === 4 ? reject['Fora do ICP'] : null })),
    ...leads.slice(17, 30).map((org) => ({ deliveryId: d2.id, organizationId: org.id, status: 'entregue' as const })),
  ]);
  await db.insert(s.deliveryReviews).values({ deliveryId: d1.id, reviewerId: davi.id, reviewedOn: day(-5), approved: 17, rejected: 1, note: 'Uma empresa de varejo passou; reforçar o filtro de segmento.' });

  /* Interações */
  const [ata] = await db
    .insert(s.pages)
    .values({
      entityType: 'conta',
      entityId: accH.id,
      title: 'Ata · Reunião de passagem do Comercial',
      kind: 'ata',
      ownerId: luiz.id,
      content: doc(
        h(2, 'Participantes'),
        p({ mention: `pessoa:${rafael.id}`, label: 'Rafael Lima' }, ', ', { mention: `pessoa:${luiz.id}`, label: 'Luiz Andrade' }, ' e ', { mention: `pessoa:${davi.id}`, label: 'Davi' }, '.'),
        h(2, 'O que foi vendido'),
        p('Leads com 100 empresas por ciclo e Treinamento mensal. A Marina decide e aprova o ICP; o Bruno opera.'),
        h(2, 'Combinados'),
        todo(['Agendar o kickoff para quinta', true], ['Pedir a base de exclusão atualizada ao Bruno', false], ['Levar rascunho do ICP para o kickoff', false]),
        p('Seguir o ', { mention: `pagina:${kickProc.id}`, label: 'Processo de kickoff' }, ' e abrir a tarefa ', { mention: `tarefa:${kickoff.id}`, label: 'Fazer o kickoff com o cliente' }, '.'),
      ),
    })
    .returning();
  const [intPass, intKick] = await db
    .insert(s.interactions)
    .values([
      { accountId: accH.id, typeId: itype['Reunião'], at: at(-5, 14), durationMin: 30, title: 'Passagem do Comercial', summary: 'Rafael apresentou o contrato e o contexto da Horizonte.', nextStep: 'Agendar kickoff', pageId: ata.id, createdById: luiz.id },
      { accountId: accH.id, typeId: itype['Reunião'], at: at(1, 10), durationMin: 60, title: 'Kickoff com Marina e Bruno', nextStep: 'Aprovar ICP e data da primeira lista', createdById: luiz.id },
      { accountId: accH.id, typeId: itype['Email'], at: at(-1, 11), title: 'Convite do kickoff enviado', createdById: luiz.id },
      { accountId: accA.id, typeId: itype['Ligação'], at: at(-3, 16), durationMin: 15, title: 'Henrique quer discutir renovação', summary: 'Gostou das últimas listas; quer incluir saúde.', nextStep: 'Reunião de renovação', createdById: luiz.id },
    ])
    .returning();
  await db.insert(s.interactionParticipants).values([
    { interactionId: intPass.id, personId: rafael.id },
    { interactionId: intPass.id, personId: luiz.id },
    { interactionId: intKick.id, contactId: marina.id },
    { interactionId: intKick.id, contactId: bruno.id },
    { interactionId: intKick.id, personId: luiz.id },
  ]);

  /* Notas do cliente e conhecimento */
  const [briefing] = await db
    .insert(s.pages)
    .values({
      entityType: 'conta',
      entityId: accH.id,
      title: 'Estratégia da conta',
      kind: 'nota',
      ownerId: luiz.id,
      content: doc(
        h(2, 'Passagem do Comercial'),
        ul('Dor: time comercial de três pessoas sem lista qualificada; vendem por indicação.', 'Objetivo: abrir 20 reuniões por mês com indústrias e empresas de software.', 'Expectativa: primeira lista em até duas semanas após o kickoff.', 'Risco: a sócia aprova tudo e tem pouca agenda.'),
        h(2, 'Onde a Horizonte quer chegar'),
        p('Sair da dependência de indicação. Começar por indústrias do Sul, onde a Marina já tem cases.'),
        h(2, 'Cuidados'),
        ul('A Marina tem pouca agenda: concentrar aprovações em uma reunião por ciclo.', 'O Bruno é quem usa as listas no dia a dia; o feedback vem dele.'),
        p('Contrato: ', { mention: `contrato:${ctH.id}`, label: 'Leads e Treinamento' }, '. Responsável: ', { mention: `pessoa:${luiz.id}`, label: 'Luiz Andrade' }, '.'),
      ),
    })
    .returning();
  const [playbook] = await db
    .insert(s.pages)
    .values({
      environmentId: envOp.id,
      title: 'Playbook de entrega de Leads',
      icon: 'envios',
      kind: 'playbook',
      ownerId: davi.id,
      content: doc(h(2, 'Ciclo'), p('Cada ciclo começa no kickoff ou na primeira parcial do ciclo anterior. Conferir amostra antes de disponibilizar.'), p('Exemplo de conta em operação: ', { mention: `conta:${accA.id}`, label: 'Aurora Comercial' }, '.')),
    })
    .returning();
  await db.insert(s.pages).values([
    { environmentId: envEquipe.id, title: 'Como a Echo trabalha', icon: 'inicio', kind: 'documento', ownerId: davi.id, content: doc(p('Valores, rituais e a forma de atender os clientes.')) },
    { environmentId: envLuiz.id, title: 'Diário · hoje', kind: 'diario', ownerId: luiz.id, content: doc(p('Ligar para ', { mention: `conta:${accA.id}`, label: 'Aurora Comercial' }, ' sobre a renovação. Cobrar o Bruno da ', { mention: `conta:${accH.id}`, label: 'Horizonte Estúdio' }, '.')) },
  ]);
  void playbook;

  /* Menções extraídas dos documentos (o servidor faz isso a cada salvamento) */
  const allPages = await db.select().from(s.pages);
  const mentionRows: Array<typeof s.mentions.$inferInsert> = [];
  const walk = (node: unknown, push: (id: string) => void) => {
    if (!node || typeof node !== 'object') return;
    const n = node as { type?: string; attrs?: { id?: string }; content?: unknown[] };
    if (n.type === 'mention' && n.attrs?.id) push(n.attrs.id);
    n.content?.forEach((child) => walk(child, push));
  };
  for (const page of allPages)
    walk(page.content, (id) => {
      const [targetType, targetId] = id.split(':');
      mentionRows.push({ sourceType: 'pagina', sourceId: page.id, targetType: targetType as s.EntityType, targetId: Number(targetId) });
    });
  for (const t of created)
    walk(t.description, (id) => {
      const [targetType, targetId] = id.split(':');
      mentionRows.push({ sourceType: 'tarefa', sourceId: t.id, targetType: targetType as s.EntityType, targetId: Number(targetId) });
    });
  if (mentionRows.length) await db.insert(s.mentions).values(mentionRows);
  void briefing;

  const [supCont, supCrm, supDados, supCowork] = await db
    .insert(s.organizations)
    .values([{ tradeName: 'Contábil Exemplo' }, { tradeName: 'CRM Exemplo' }, { tradeName: 'Base de Dados Exemplo' }, { tradeName: 'Coworking Exemplo' }])
    .returning();

  const recs = await db
    .insert(s.finRecurrences)
    .values([
      { kind: 'despesa', title: 'Pró labore dos sócios', categoryId: catPro.id, costCenterId: ccEstrutura.id, finAccountId: banco.id, amountCents: 2_000_00, dayOfMonth: 5, startOn: firstOfYearAgo, createdById: davi.id },
      { kind: 'despesa', title: 'Assinatura do CRM', categoryId: catSoft.id, costCenterId: ccLeads.id, finAccountId: cartao.id, supplierId: supCrm.id, amountCents: 290_00, dayOfMonth: 10, startOn: firstOfYearAgo, createdById: davi.id },
      { kind: 'despesa', title: 'Base de dados de empresas', categoryId: catDados.id, costCenterId: ccLeads.id, finAccountId: cartao.id, supplierId: supDados.id, amountCents: 650_00, dayOfMonth: 15, startOn: firstOfYearAgo, createdById: davi.id },
      { kind: 'despesa', title: 'Coworking', categoryId: catEsc.id, costCenterId: ccEstrutura.id, finAccountId: banco.id, supplierId: supCowork.id, amountCents: 900_00, dayOfMonth: 5, startOn: firstOfYearAgo, createdById: davi.id },
      { kind: 'despesa', title: 'Contabilidade', categoryId: catCont.id, costCenterId: ccEstrutura.id, finAccountId: banco.id, supplierId: supCont.id, amountCents: 450_00, dayOfMonth: 10, startOn: firstOfYearAgo, createdById: davi.id },
    ])
    .returning();

  /* Histórico: 11 meses fechados, valores fictícios que crescem devagar. */
  const monthAt = (back: number) => {
    const d = new Date(Date.UTC(today.getFullYear(), today.getMonth() - back, 1));
    return iso(d);
  };
  const dueIn = (first: string, dayN: number) => `${first.slice(0, 8)}${String(Math.min(dayN, 28)).padStart(2, '0')}`;
  for (let back = 11; back >= 1; back--) {
    const first = monthAt(back);
    const revenue = 3_400_00 + (11 - back) * 120_00 + (back % 3) * 150_00;
    const entries: Array<typeof s.ledgerEntries.$inferInsert & { pay: number }> = [
      { kind: 'receita', title: 'Mensalidades de clientes', categoryId: catRec.id, amountCents: revenue, accrualMonth: first, dueOn: dueIn(first, 10), finAccountId: asaas.id, origin: 'importacao', createdById: davi.id, pay: asaas.id },
      ...recs.map((r) => ({ kind: r.kind, title: r.title, categoryId: r.categoryId, costCenterId: r.costCenterId, amountCents: r.amountCents, accrualMonth: first, dueOn: dueIn(first, r.dayOfMonth), finAccountId: r.finAccountId, supplierId: r.supplierId, recurrenceId: r.id, origin: 'recorrencia' as const, createdById: davi.id, pay: r.finAccountId! })),
      { kind: 'despesa', title: 'Impostos do mês', categoryId: catImp.id, costCenterId: ccEstrutura.id, amountCents: Math.round(revenue * 0.06), accrualMonth: first, dueOn: dueIn(first, 20), finAccountId: banco.id, origin: 'importacao', createdById: davi.id, pay: banco.id },
      { kind: 'despesa', title: 'Taxas do Asaas', categoryId: catTaxa.id, amountCents: 89_00, accrualMonth: first, dueOn: dueIn(first, 12), finAccountId: asaas.id, origin: 'importacao', createdById: davi.id, pay: asaas.id },
    ];
    if (back % 4 === 0) entries.push({ kind: 'despesa', title: 'Freelancer de pesquisa', categoryId: catFree.id, costCenterId: ccLeads.id, amountCents: 600_00, accrualMonth: first, dueOn: dueIn(first, 22), finAccountId: banco.id, origin: 'importacao', createdById: davi.id, pay: banco.id });
    if (back === 7) entries.push({ kind: 'receita', title: 'Workshop avulso', categoryId: catOutras.id, amountCents: 2_500_00, accrualMonth: first, dueOn: dueIn(first, 18), finAccountId: asaas.id, origin: 'importacao', createdById: davi.id, pay: asaas.id });
    for (const { pay, ...e } of entries) {
      const [row] = await db.insert(s.ledgerEntries).values(e).returning();
      // Compra no cartão fica paga no cartão; a fatura sai do banco por transferência.
      await db.insert(s.settlements).values({ entryId: row.id, amountCents: row.amountCents, settledOn: row.dueOn, finAccountId: pay, createdById: davi.id });
    }
    // Repasse do Asaas para o banco e pagamento da fatura do cartão: transferências, fora do resultado.
    const cardTotal = recs.filter((r) => r.finAccountId === cartao.id).reduce((t, r) => t + r.amountCents, 0);
    const moves: Array<typeof s.finTransfers.$inferInsert> = [
      { fromId: asaas.id, toId: banco.id, amountCents: revenue - 89_00 + (back === 7 ? 2_500_00 : 0), on: dueIn(first, 25), note: 'Repasse do Asaas', createdById: davi.id },
      { fromId: banco.id, toId: cartao.id, amountCents: cardTotal, on: dueIn(monthAt(back - 1), 5), note: 'Fatura do cartão', createdById: davi.id },
    ];
    await db.insert(s.finTransfers).values(moves.filter((m) => m.on <= day(0)));
  }

  /* Cobrança do mês passado da Aurora: paga em parte, o resto está em atraso. */
  const [mensal] = await db.insert(s.ledgerEntries).values({ kind: 'receita', title: 'Leads · Aurora Comercial', categoryId: catRec.id, amountCents: 3_000_00, accrualMonth: monthAt(1), dueOn: day(-8), finAccountId: asaas.id, accountId: accA.id, contractId: ctA.id, contractItemId: itALeads.id, origin: 'contrato', createdById: davi.id }).returning();
  await db.insert(s.settlements).values({ entryId: mensal.id, amountCents: 1_000_00, settledOn: day(-6), finAccountId: asaas.id, createdById: davi.id });

  await db.insert(s.notifications).values([
    { personId: luiz.id, event: 'comentario', entityType: 'tarefa', entityId: kickoff.id, title: 'Davi comentou em Fazer o kickoff com o cliente', actorId: davi.id, createdAt: at(-1, 16) },
    { personId: luiz.id, event: 'prazo', entityType: 'tarefa', entityId: auroraDelivery.id, title: 'Entregar a lista do ciclo · dezembro vence amanhã', createdAt: at(0, 7) },
    { personId: davi.id, event: 'atribuicao', entityType: 'tarefa', entityId: renewal.id, title: 'Luiz atribuiu a você Reunião de renovação com o Henrique', actorId: luiz.id, createdAt: at(-3, 17) },
  ]);
  await db.insert(s.favorites).values([{ personId: davi.id, entityType: 'conta', entityId: accH.id }, { personId: luiz.id, entityType: 'conta', entityId: accH.id }]);

  console.log('Base de demonstração pronta.');
  await sql.end();
}

main().catch(async (error) => {
  console.error(error);
  await sql.end();
  process.exit(1);
});
