/*
 * Base de demonstração. Todos os nomes, CNPJs e valores são fictícios.
 * Recria tudo do zero: `npm run db:seed`.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';

import * as s from '../src/db/schema';

const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const db = drizzle(sql, { schema: s });

const today = new Date();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (offset: number) => {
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

async function main() {
  await sql.unsafe(`do $$ declare r record; begin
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
    ...allow(gestor.id, 'conta', ['ver', 'editar'], 'proprio'),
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

  const hash = await bcrypt.hash(process.env.SEED_PASSWORD ?? 'echoos-demo-2026', 10);
  const [davi, luiz, carla, rafael] = await db
    .insert(s.people)
    .values([
      { name: 'Davi', email: 'davi@demo.echoos', passwordHash: hash, roleId: diretoria.id },
      { name: 'Luiz Andrade', email: 'luiz@demo.echoos', passwordHash: hash, roleId: gestor.id },
      { name: 'Carla Mendes', email: 'carla@demo.echoos', passwordHash: hash, roleId: gestor.id },
      { name: 'Rafael Lima', email: 'rafael@demo.echoos', passwordHash: hash, roleId: comercial.id },
    ])
    .returning();
  await db.insert(s.memberships).values([
    { personId: davi.id, departmentId: dDir.id, title: 'Diretor' },
    { personId: luiz.id, departmentId: dOp.id, title: 'Gestor de carteira', supervisorId: davi.id },
    { personId: carla.id, departmentId: dOp.id, title: 'Especialista em treinamento', supervisorId: davi.id },
    { personId: rafael.id, departmentId: dCom.id, title: 'Executivo comercial', supervisorId: davi.id },
  ]);
  void dFin;

  /* Taxonomias */
  const tax = async (taxonomy: s.TaxonomyKey, labels: string[]) =>
    Object.fromEntries((await db.insert(s.taxonomyValues).values(labels.map((label, position) => ({ taxonomy, label, position }))).returning()).map((row) => [row.label, row.id]));
  const seg = await tax('segmento', ['Tecnologia B2B', 'Software para empresas', 'Indústria', 'Serviços profissionais', 'Varejo ao consumidor', 'Saúde', 'Logística', 'Educação']);
  const reg = await tax('regiao', ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS', 'Sul', 'Sudeste']);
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
          { schemeId: scheme.id, name: 'Em revisão', category: 'em_andamento', position: 3 },
          { schemeId: scheme.id, name: 'Concluída', category: 'concluido', position: 4 },
          { schemeId: scheme.id, name: 'Cancelada', category: 'cancelado', position: 5 },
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
          { name: 'Onboarding', icon: 'inicio', schemeId: scheme.id },
          { name: 'Reunião', icon: 'reuniao', schemeId: scheme.id },
          { name: 'Entrega de lista', icon: 'envios', schemeId: scheme.id, requiresEvidence: true, deliveryTypeId: dtList.id },
          { name: 'Feedback', icon: 'conversas', schemeId: scheme.id },
          { name: 'Sessão de treinamento', icon: 'pessoas', schemeId: scheme.id, deliveryTypeId: dtSession.id },
          { name: 'Ajuste', icon: 'nota', schemeId: scheme.id },
          { name: 'Tarefa interna', icon: 'tarefa', schemeId: scheme.id },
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

  /* Conhecimento: ambientes e páginas de processo */
  const [envEquipe, envOp, envDavi, envLuiz] = await db
    .insert(s.environments)
    .values([
      { name: 'Echo', kind: 'empresa' },
      { name: 'Operação', kind: 'departamento', departmentId: dOp.id },
      { name: 'Pessoal', kind: 'pessoal', ownerId: davi.id },
      { name: 'Pessoal', kind: 'pessoal', ownerId: luiz.id },
    ])
    .returning();
  void envDavi;

  /* Modelos de projeto (o motor único: etapas e ligações em tabela) */
  const [tplLeads, tplTrein] = await db
    .insert(s.projectTemplates)
    .values([
      { serviceId: svLeads.id, name: 'Primeiro ciclo de Leads', isDefault: true },
      { serviceId: svTrein.id, name: 'Primeira sessão de treinamento', isDefault: true },
    ])
    .returning();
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
  const steps = await db
    .insert(s.templateSteps)
    .values([
      { templateId: tplLeads.id, taskTypeId: tt['Onboarding'], title: 'Alinhar o kickoff', trigger: 'assinatura', delayDays: 3, instructionsPageId: kickProc.id, checklist: [{ text: 'Conferir serviços e volume com o cliente', required: true }, { text: 'Identificar quem aprova o ICP', required: false }], x: 0, y: 0 },
      { templateId: tplLeads.id, taskTypeId: tt['Onboarding'], title: 'Confirmar o perfil de cliente ideal', delayDays: 2, x: 0, y: 1 },
      { templateId: tplLeads.id, taskTypeId: tt['Entrega de lista'], title: 'Disponibilizar a primeira lista', delayDays: 7, x: 0, y: 2 },
      { templateId: tplLeads.id, taskTypeId: tt['Feedback'], title: 'Recolher feedback do primeiro ciclo', delayDays: 5, endsOnboarding: true, x: 0, y: 3 },
      { templateId: tplTrein.id, taskTypeId: tt['Onboarding'], title: 'Preparar a pauta com o cliente', trigger: 'assinatura', delayDays: 2, x: 0, y: 0 },
      { templateId: tplTrein.id, taskTypeId: tt['Sessão de treinamento'], title: 'Realizar a sessão de treinamento', delayDays: 5, endsOnboarding: true, assignee: 'pessoa', assigneeId: carla.id, x: 0, y: 1 },
      { templateId: tplTrein.id, taskTypeId: tt['Tarefa interna'], title: 'Enviar o material da sessão', delayDays: 1, x: -1, y: 2 },
      { templateId: tplTrein.id, taskTypeId: tt['Feedback'], title: 'Conferir a aplicação com o time do cliente', delayDays: 7, x: 1, y: 2 },
    ])
    .returning();
  await db.insert(s.templateLinks).values([
    { fromStepId: steps[0].id, toStepId: steps[1].id },
    { fromStepId: steps[1].id, toStepId: steps[2].id },
    { fromStepId: steps[2].id, toStepId: steps[3].id },
    { fromStepId: steps[4].id, toStepId: steps[5].id },
    { fromStepId: steps[5].id, toStepId: steps[6].id },
    { fromStepId: steps[5].id, toStepId: steps[7].id },
  ]);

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
      { organizationId: orgHorizonte.id, name: 'Marina Duarte', title: 'Sócia diretora', email: 'marina@horizonte.exemplo', phone: '(41) 99999-0101' },
      { organizationId: orgHorizonte.id, name: 'Bruno Teles', title: 'Coordenador comercial', email: 'bruno@horizonte.exemplo', phone: '(41) 99999-0102' },
      { organizationId: orgHorizonte.id, name: 'Paula Freitas', title: 'Financeiro', email: 'financeiro@horizonte.exemplo' },
      { organizationId: orgAurora.id, name: 'Henrique Sato', title: 'Head de vendas', email: 'henrique@aurora.exemplo', phone: '(11) 98888-0201' },
      { organizationId: orgAurora.id, name: 'Lia Campos', title: 'Analista de marketing', email: 'lia@aurora.exemplo' },
    ])
    .returning();
  const [marina, bruno, paula, henrique, lia] = contactsRows;

  /* Contas */
  const [accH, accA] = await db
    .insert(s.accounts)
    .values([
      { organizationId: orgHorizonte.id, ownerId: luiz.id, startOn: day(-6), kickoffOn: day(1), originId: origin['Indicação'], soldById: rafael.id, pain: 'Time comercial de três pessoas sem lista qualificada; vendem por indicação.', goal: 'Abrir 20 reuniões por mês com indústrias e empresas de software.', expectation: 'Primeira lista em até duas semanas após o kickoff.', risks: 'A sócia aprova tudo e tem pouca agenda.', driveUrl: 'https://drive.exemplo/horizonte' },
      { organizationId: orgAurora.id, ownerId: luiz.id, startOn: day(-75), kickoffOn: day(-70), originId: origin['Outbound'], soldById: rafael.id, pain: 'Pipeline concentrado em poucos setores.', goal: 'Diversificar para logística e saúde.', expectation: 'Duas entregas por mês.', risks: 'Troca recente do head de vendas.' },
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
      { contractId: ctH.id, serviceId: svLeads.id, billing: 'mensal', amountCents: 1_200_00, volumePerCycle: 100, startOn: day(-6), phase: 'onboarding', milestoneStepId: steps[3].id },
      { contractId: ctH.id, serviceId: svTrein.id, billing: 'mensal', amountCents: 600_00, startOn: day(-6), phase: 'onboarding', milestoneStepId: steps[5].id },
      { contractId: ctA.id, serviceId: svLeads.id, billing: 'mensal', amountCents: 3_000_00, volumePerCycle: 100, startOn: day(-75), phase: 'ongoing', milestoneStepId: steps[3].id },
    ])
    .returning();
  await db.insert(s.contractChanges).values({ contractId: ctA.id, itemId: itALeads.id, kind: 'reajuste', effectiveOn: day(-15), beforeCents: 2_800_00, afterCents: 3_000_00, note: 'Reajuste combinado na renovação do escopo.', authorId: davi.id });

  /* Projetos: um por item de contrato */
  const [pjHLeads, pjHTrein, pjALeads] = await db
    .insert(s.projects)
    .values([
      { spaceId: spLeads.id, name: 'Leads · Horizonte Estúdio', accountId: accH.id, contractItemId: itHLeads.id, templateId: tplLeads.id, templateVersion: 1, ownerId: luiz.id, startOn: day(-6) },
      { spaceId: spTrein.id, name: 'Treinamento · Horizonte Estúdio', accountId: accH.id, contractItemId: itHTrein.id, templateId: tplTrein.id, templateVersion: 1, ownerId: luiz.id, startOn: day(-6) },
      { spaceId: spLeads.id, name: 'Leads · Aurora Comercial', accountId: accA.id, contractItemId: itALeads.id, templateId: tplLeads.id, templateVersion: 1, ownerId: luiz.id, startOn: day(-75) },
    ])
    .returning();
  const [pjInterno] = await db.insert(s.projects).values({ spaceId: spInterno.id, name: 'Implantação do EchoOS', ownerId: davi.id, startOn: day(-10) }).returning();

  /* Tarefas */
  type T = typeof s.tasks.$inferInsert;
  const task = (t: Partial<T> & Pick<T, 'projectId' | 'typeId' | 'title' | 'statusId'>): T => ({ priorityId: pr['Normal'], assigneeId: luiz.id, createdById: davi.id, origin: 'modelo', ...t });
  const created = await db
    .insert(s.tasks)
    .values([
      // Horizonte · Leads
      task({ projectId: pjHLeads.id, typeId: tt['Onboarding'], title: 'Alinhar o kickoff', statusId: st['Em andamento'], priorityId: pr['Alta'], internalDue: day(-3), clientDue: day(-2), startOn: day(-6), templateStepId: steps[0].id, rank: 0, description: doc(p('Combinar a data do kickoff, conferir o que foi contratado e descobrir quem aprova o ICP. Procedimento: ', { mention: `pagina:${kickProc.id}`, label: 'Processo de kickoff' }, '.')) }),
      task({ projectId: pjHLeads.id, typeId: tt['Onboarding'], title: 'Confirmar o perfil de cliente ideal', statusId: st['A fazer'], internalDue: day(3), clientDue: day(4), templateStepId: steps[1].id, rank: 1 }),
      task({ projectId: pjHLeads.id, typeId: tt['Entrega de lista'], title: 'Disponibilizar a primeira lista', statusId: st['A fazer'], internalDue: day(10), clientDue: day(11), templateStepId: steps[2].id, rank: 2 }),
      task({ projectId: pjHLeads.id, typeId: tt['Feedback'], title: 'Recolher feedback do primeiro ciclo', statusId: st['A fazer'], internalDue: day(15), clientDue: day(16), templateStepId: steps[3].id, rank: 3 }),
      task({ projectId: pjHLeads.id, typeId: tt['Ajuste'], title: 'Pedir a base de exclusão atualizada', statusId: st['Aguardando cliente'], internalDue: day(-1), clientDue: day(0), origin: 'pessoa', createdById: luiz.id, rank: 4 }),
      // Horizonte · Treinamento
      task({ projectId: pjHTrein.id, typeId: tt['Onboarding'], title: 'Preparar a pauta com o cliente', statusId: st['A fazer'], priorityId: pr['Alta'], internalDue: day(-4), clientDue: day(-3), templateStepId: steps[4].id, rank: 0 }),
      task({ projectId: pjHTrein.id, typeId: tt['Sessão de treinamento'], title: 'Realizar a sessão de treinamento', statusId: st['A fazer'], assigneeId: carla.id, internalDue: day(5), clientDue: day(6), templateStepId: steps[5].id, rank: 1 }),
      task({ projectId: pjHTrein.id, typeId: tt['Tarefa interna'], title: 'Enviar o material da sessão', statusId: st['A fazer'], assigneeId: carla.id, internalDue: day(6), templateStepId: steps[6].id, rank: 2 }),
      task({ projectId: pjHTrein.id, typeId: tt['Feedback'], title: 'Conferir a aplicação com o time do cliente', statusId: st['A fazer'], internalDue: day(12), templateStepId: steps[7].id, rank: 3 }),
      // Aurora · Leads (operação rodando)
      task({ projectId: pjALeads.id, typeId: tt['Onboarding'], title: 'Alinhar o kickoff', statusId: st['Concluída'], internalDue: day(-72), completedAt: at(-71), completedById: luiz.id, templateStepId: steps[0].id, rank: 0 }),
      task({ projectId: pjALeads.id, typeId: tt['Feedback'], title: 'Recolher feedback do primeiro ciclo', statusId: st['Concluída'], internalDue: day(-50), completedAt: at(-49), completedById: luiz.id, templateStepId: steps[3].id, rank: 1 }),
      task({ projectId: pjALeads.id, typeId: tt['Entrega de lista'], title: 'Entrega de leads · ciclo de dezembro', statusId: st['Em revisão'], priorityId: pr['Alta'], internalDue: day(0), clientDue: day(1), templateStepId: steps[2].id, occurrence: 3, rank: 2 }),
      task({ projectId: pjALeads.id, typeId: tt['Reunião'], title: 'Reunião de renovação com o Henrique', statusId: st['A fazer'], priorityId: pr['Urgente'], assigneeId: davi.id, internalDue: day(2), clientDue: day(3), origin: 'pessoa', rank: 3 }),
      // Interno
      task({ projectId: pjInterno.id, typeId: tt['Tarefa interna'], title: 'Revisar os modelos de fluxo com o time', statusId: st['Em andamento'], assigneeId: davi.id, internalDue: day(4), origin: 'pessoa', rank: 0 }),
    ])
    .returning();
  const byTitle = (title: string, project: number) => created.find((t) => t.title === title && t.projectId === project)!;
  const kickoff = byTitle('Alinhar o kickoff', pjHLeads.id);
  const icpTask = byTitle('Confirmar o perfil de cliente ideal', pjHLeads.id);
  const listTask = byTitle('Disponibilizar a primeira lista', pjHLeads.id);
  const feedbackTask = byTitle('Recolher feedback do primeiro ciclo', pjHLeads.id);
  const exclusion = byTitle('Pedir a base de exclusão atualizada', pjHLeads.id);
  const pauta = byTitle('Preparar a pauta com o cliente', pjHTrein.id);
  const sessao = byTitle('Realizar a sessão de treinamento', pjHTrein.id);
  const auroraDelivery = byTitle('Entrega de leads · ciclo de dezembro', pjALeads.id);

  await db.insert(s.taskDependencies).values([
    { beforeId: kickoff.id, afterId: icpTask.id, lagDays: 2 },
    { beforeId: icpTask.id, afterId: listTask.id, lagDays: 7 },
    { beforeId: listTask.id, afterId: feedbackTask.id, lagDays: 5 },
    { beforeId: pauta.id, afterId: sessao.id, lagDays: 5 },
  ]);
  await db.insert(s.checklistItems).values([
    { taskId: kickoff.id, text: 'Conferir serviços e volume com o cliente', required: true, position: 0, doneAt: at(-1), doneById: luiz.id },
    { taskId: kickoff.id, text: 'Identificar quem aprova o ICP', required: false, position: 1 },
    { taskId: kickoff.id, text: 'Enviar convite da reunião', required: true, position: 2 },
    { taskId: auroraDelivery.id, text: 'Conferir amostra de 20 empresas', required: true, position: 0, doneAt: at(0, 9), doneById: luiz.id },
    { taskId: auroraDelivery.id, text: 'Remover empresas da base de exclusão', required: true, position: 1 },
  ]);
  await db.insert(s.taskBlocks).values({ taskId: exclusion.id, reasonId: (await db.query.taxonomyValues.findFirst({ where: (t, { eq }) => eq(t.label, 'Aguardando dados do cliente') }))!.id, waitingOn: 'cliente', note: 'Bruno ficou de mandar a planilha atualizada.', openedById: luiz.id, openedAt: at(-2) });
  await db.insert(s.comments).values([
    { entityType: 'tarefa', entityId: kickoff.id, authorId: luiz.id, body: 'Marina pediu para fazer quinta às 10h. Mandei o convite para ela e para o Bruno.', createdAt: at(-1, 15) },
    { entityType: 'tarefa', entityId: kickoff.id, authorId: davi.id, body: 'Boa. Leva o modelo de ata de kickoff e já sai com a data da primeira lista.', createdAt: at(-1, 16) },
    { entityType: 'tarefa', entityId: auroraDelivery.id, authorId: luiz.id, body: 'Segunda parcial pronta, falta a conferência interna.', createdAt: at(0, 9) },
  ]);

  /* ICP estruturado da Horizonte */
  const [icpH] = await db.insert(s.icpVersions).values({ accountId: accH.id, number: 1, status: 'vigente', effectiveOn: day(-2), approvedByContactId: marina.id, approvedOn: day(-2), evidenceUrl: 'https://drive.exemplo/horizonte/aprovacao-icp.pdf', reason: 'Primeira versão, combinada na venda.', grayArea: 'Se a oferta B2B for secundária, encaminhar para revisão.', contactsPerCompany: 2, createdById: luiz.id }).returning();
  await db.insert(s.icpCriteria).values([
    { versionId: icpH.id, dimension: 'segmento', operator: 'incluir', valueId: seg['Indústria'] },
    { versionId: icpH.id, dimension: 'segmento', operator: 'incluir', valueId: seg['Software para empresas'] },
    { versionId: icpH.id, dimension: 'segmento', operator: 'excluir', valueId: seg['Varejo ao consumidor'] },
    { versionId: icpH.id, dimension: 'regiao', operator: 'incluir', valueId: reg['Sul'] },
    { versionId: icpH.id, dimension: 'regiao', operator: 'incluir', valueId: reg['SP'] },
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
        p('Seguir o ', { mention: `pagina:${kickProc.id}`, label: 'Processo de kickoff' }, ' e abrir a tarefa ', { mention: `tarefa:${kickoff.id}`, label: 'Alinhar o kickoff' }, '.'),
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

  /* Financeiro mínimo */
  const [catServ] = await db.insert(s.finCategories).values({ name: 'Serviços', kind: 'receita' }).returning();
  await db.insert(s.finCategories).values(['Equipe e prestadores', 'Comissões', 'Ferramentas e dados', 'Infraestrutura', 'Marketing', 'Impostos e taxas', 'Administrativo'].map((name) => ({ name, kind: 'despesa' as const })));
  const [mensal] = await db.insert(s.ledgerEntries).values({ kind: 'receita', title: 'Mensalidade Leads · Aurora', categoryId: catServ.id, amountCents: 3_000_00, accrualMonth: day(-1).slice(0, 8) + '01', dueOn: day(3), accountId: accA.id, contractId: ctA.id, contractItemId: itALeads.id, origin: 'contrato', createdById: davi.id }).returning();
  await db.insert(s.settlements).values({ entryId: mensal.id, amountCents: 1_000_00, settledOn: day(-1), createdById: davi.id });

  /* Visões salvas que vêm prontas */
  await db.insert(s.savedViews).values([
    { collection: 'tarefas', name: 'Quadro', kind: 'quadro', config: { groupBy: 'status' }, position: 0 },
    { collection: 'tarefas', name: 'Lista por prazo', kind: 'lista', config: { sort: [{ field: 'prazo', dir: 'asc' }] }, position: 1 },
    { collection: 'tarefas', name: 'Tabela', kind: 'tabela', config: { columns: ['status', 'responsavel', 'prazo', 'prazoCliente', 'prioridade', 'tipo', 'projeto'] }, position: 2 },
    { collection: 'tarefas', name: 'Calendário', kind: 'calendario', config: {}, position: 3 },
    { collection: 'tarefas', name: 'Linha do tempo', kind: 'linha_do_tempo', config: {}, position: 4 },
  ]);

  await db.insert(s.notifications).values([
    { personId: luiz.id, event: 'comentario', entityType: 'tarefa', entityId: kickoff.id, title: 'Davi comentou em Alinhar o kickoff', actorId: davi.id, createdAt: at(-1, 16) },
    { personId: luiz.id, event: 'prazo', entityType: 'tarefa', entityId: auroraDelivery.id, title: 'Entrega de leads · ciclo de dezembro vence hoje', createdAt: at(0, 7) },
    { personId: davi.id, event: 'atribuicao', entityType: 'tarefa', entityId: byTitle('Reunião de renovação com o Henrique', pjALeads.id).id, title: 'Luiz atribuiu a você Reunião de renovação com o Henrique', actorId: luiz.id, createdAt: at(-3, 17) },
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
