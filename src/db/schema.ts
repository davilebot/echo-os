import { sql } from 'drizzle-orm';

import type { ContractFacts } from '@/lib/contract-pdf';
import {
  bigint,
  customType,
  boolean,
  date,
  index,
  integer,
  jsonb,
  type AnyPgColumn,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/*
 * Modelo de dados do EchoOS reconstruído (auditoria/MODELO_DE_DADOS.md).
 *
 * Regra de ouro: texto livre só onde o conteúdo é julgamento ou narrativa.
 * Tudo que alguém vai filtrar, somar ou ligar é coluna tipada ou relação.
 *
 * Desvio consciente do documento: o corpo de uma página (e a descrição de uma
 * tarefa) é guardado como o documento do editor (JSON do Tiptap) numa coluna,
 * em vez de uma linha por bloco. As menções são extraídas desse documento a cada
 * salvamento para a tabela `mentions`, que é o que gera backlinks e o grafo.
 */

const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const cents = (name: string) => bigint(name, { mode: 'number' });

/* ============================================================================
   Pessoas, organização interna e acesso
   ========================================================================= */

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
});

/** Recurso × ação × escopo. Verificado no servidor (`lib/access.ts`). */
export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  roleId: integer('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
  resource: text('resource').$type<'conta' | 'contrato' | 'financeiro' | 'conhecimento' | 'configuracao' | 'tarefa'>().notNull(),
  action: text('action').$type<'ver' | 'criar' | 'editar' | 'aprovar'>().notNull(),
  scope: text('scope').$type<'proprio' | 'departamento' | 'subordinados' | 'tudo'>().notNull(),
});

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  leadId: integer('lead_id'),
});

export const people = pgTable('people', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  kind: text('kind').$type<'humano' | 'agente'>().notNull().default('humano'),
  roleId: integer('role_id').notNull().references(() => roles.id),
  active: boolean('active').notNull().default(true),
  /** Sobe a cada troca de senha ou desativação: derruba as sessões antigas. */
  sessionVersion: integer('session_version').notNull().default(0),
  /** Link de primeiro acesso ou de nova senha: só o hash fica no banco. */
  setupTokenHash: text('setup_token_hash'),
  setupTokenExpiresAt: timestamp('setup_token_expires_at', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: created(),
});

/** Organograma: departamento, cargo e a quem a pessoa se reporta, com histórico. */
export const memberships = pgTable('memberships', {
  id: serial('id').primaryKey(),
  personId: integer('person_id').notNull().references(() => people.id),
  departmentId: integer('department_id').notNull().references(() => departments.id),
  title: text('title'),
  supervisorId: integer('supervisor_id').references(() => people.id),
  startOn: date('start_on').notNull().defaultNow(),
  endOn: date('end_on'),
});

/** Acesso pontual a uma conta, projeto ou espaço, sem virar titular. */
export const grants = pgTable('grants', {
  id: serial('id').primaryKey(),
  personId: integer('person_id').notNull().references(() => people.id),
  objectType: text('object_type').$type<'conta' | 'projeto' | 'espaco'>().notNull(),
  objectId: integer('object_id').notNull(),
  level: text('level').$type<'ver' | 'executar' | 'ver_valores'>().notNull(),
  reason: text('reason'),
  until: date('until'),
  grantedBy: integer('granted_by').references(() => people.id),
  createdAt: created(),
});

/* ============================================================================
   Taxonomias (listas configuráveis pela diretoria)
   ========================================================================= */

export type TaxonomyKey =
  | 'segmento'
  | 'regiao'
  | 'estado'
  | 'porte'
  | 'cargo'
  | 'area'
  | 'senioridade'
  | 'motivo_saude'
  | 'tipo_interacao'
  | 'motivo_bloqueio'
  | 'origem_conta'
  | 'tema_treinamento'
  | 'motivo_encerramento'
  | 'motivo_rejeicao';

/**
 * As listas em si. As de sistema nascem com o banco (a chave é usada no
 * código); as livres a diretoria cria em Ajustes. O nome de todas é editável.
 */
/** Campo que cada valor de uma lista pode ter. `lista` guarda o id de um valor de outra lista. */
export type ListField = { key: string; label: string; type: 'texto' | 'numero' | 'lista'; list?: string };
/** Onde uma lista criada em Ajustes aparece como campo. As de sistema já têm lugar no código. */
export type ListTarget = 'empresa' | 'contato';

export const taxonomies = pgTable('taxonomies', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  system: boolean('system').notNull().default(false),
  /** Valores podem ficar dentro de outro da mesma lista (Sul › PR, Indústria › Metalurgia). */
  nested: boolean('nested').notNull().default(false),
  fields: jsonb('fields').$type<ListField[]>().notNull().default(sql`'[]'::jsonb`),
  appliesTo: text('applies_to').$type<ListTarget>(),
  position: integer('position').notNull().default(0),
  createdAt: created(),
});

export const taxonomyValues = pgTable(
  'taxonomy_values',
  {
    id: serial('id').primaryKey(),
    /** Chave da lista: uma de TaxonomyKey ou uma lista livre criada em Ajustes. */
    taxonomy: text('taxonomy')
      .notNull()
      .references(() => taxonomies.key, { onUpdate: 'cascade' }),
    label: text('label').notNull(),
    description: text('description'),
    /** Outros jeitos de escrever o mesmo valor. Casam no ICP e na importação; quem é mesclado vira apelido. */
    aliases: text('aliases').array().notNull().default(sql`'{}'::text[]`),
    parentId: integer('parent_id').references((): AnyPgColumn => taxonomyValues.id),
    /** Respostas aos campos da lista, pela chave do campo. */
    attrs: jsonb('attrs').$type<Record<string, string | number>>().notNull().default(sql`'{}'::jsonb`),
    position: integer('position').notNull().default(0),
    active: boolean('active').notNull().default(true),
  },
  (t) => [uniqueIndex('taxonomy_label').on(t.taxonomy, t.label)],
);

/** Valor escolhido numa lista criada em Ajustes, para uma empresa ou um contato. Um por lista. */
export const recordValues = pgTable(
  'record_values',
  {
    id: serial('id').primaryKey(),
    entity: text('entity').$type<ListTarget>().notNull(),
    entityId: integer('entity_id').notNull(),
    taxonomy: text('taxonomy')
      .notNull()
      .references(() => taxonomies.key, { onUpdate: 'cascade' }),
    valueId: integer('value_id')
      .notNull()
      .references(() => taxonomyValues.id),
  },
  (t) => [uniqueIndex('record_value_per_list').on(t.entity, t.entityId, t.taxonomy)],
);

/* ============================================================================
   Comercial e carteira
   ========================================================================= */

/** Uma tabela só para cliente, fornecedor e empresa entregue como lead. */
export const organizations = pgTable(
  'organizations',
  {
    id: serial('id').primaryKey(),
    cnpj: text('cnpj'),
    legalName: text('legal_name'),
    tradeName: text('trade_name').notNull(),
    segmentId: integer('segment_id').references(() => taxonomyValues.id),
    sizeId: integer('size_id').references(() => taxonomyValues.id),
    city: text('city'),
    uf: text('uf'),
    site: text('site'),
    linkedin: text('linkedin'),
    createdAt: created(),
  },
  (t) => [uniqueIndex('organizations_cnpj').on(t.cnpj).where(sql`${t.cnpj} is not null`)],
);

export const contacts = pgTable('contacts', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').notNull().references(() => organizations.id),
  name: text('name').notNull(),
  /** Como o cargo foi escrito. O cargo da lista (`titleId`) é o que filtra e cruza com o ICP. */
  title: text('title'),
  titleId: integer('title_id').references(() => taxonomyValues.id),
  email: text('email'),
  phone: text('phone'),
  linkedin: text('linkedin'),
  active: boolean('active').notNull().default(true),
});

export const accounts = pgTable('accounts', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').notNull().unique().references(() => organizations.id),
  ownerId: integer('owner_id').notNull().references(() => people.id),
  originId: integer('origin_id').references(() => taxonomyValues.id),
  soldById: integer('sold_by_id').references(() => people.id),
  /** Cliente correspondente no Asaas, ligado pelo CNPJ na sincronização. */
  asaasCustomerId: text('asaas_customer_id').unique(),
  /* Passagem do Comercial, links e estratégia moram na página "Estratégia da conta". Início e kickoff vêm do contrato e da rotina. */
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: created(),
});

export type ContactRole = 'decisor' | 'operacional' | 'financeiro' | 'aprovador_icp';

export const accountContacts = pgTable(
  'account_contacts',
  {
    id: serial('id').primaryKey(),
    accountId: integer('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    contactId: integer('contact_id').notNull().references(() => contacts.id),
    roles: text('roles').array().$type<ContactRole[]>().notNull().default(sql`'{}'::text[]`),
    primary: boolean('primary').notNull().default(false),
  },
  (t) => [uniqueIndex('account_contact').on(t.accountId, t.contactId)],
);

export const healthSignals = pgTable('health_signals', {
  id: serial('id').primaryKey(),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  reasonId: integer('reason_id').notNull().references(() => taxonomyValues.id),
  level: text('level').$type<'atencao' | 'risco'>().notNull(),
  note: text('note'),
  authorId: integer('author_id').notNull().references(() => people.id),
  createdAt: created(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const interactions = pgTable('interactions', {
  id: serial('id').primaryKey(),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  typeId: integer('type_id').notNull().references(() => taxonomyValues.id),
  at: timestamp('at', { withTimezone: true }).notNull(),
  durationMin: integer('duration_min'),
  title: text('title').notNull(),
  summary: text('summary'),
  nextStep: text('next_step'),
  /** A ata, em blocos. */
  pageId: integer('page_id'),
  createdById: integer('created_by_id').notNull().references(() => people.id),
  createdAt: created(),
});

export const interactionParticipants = pgTable('interaction_participants', {
  id: serial('id').primaryKey(),
  interactionId: integer('interaction_id').notNull().references(() => interactions.id, { onDelete: 'cascade' }),
  contactId: integer('contact_id').references(() => contacts.id),
  personId: integer('person_id').references(() => people.id),
});

/* ============================================================================
   Catálogo, contratos e itens
   ========================================================================= */

export type Billing = 'mensal' | 'contratacao' | 'volume' | 'sessao';

export const deliveryTypes = pgTable('delivery_types', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  unit: text('unit').notNull(),
  requiresIcp: boolean('requires_icp').notNull().default(false),
  requiresReview: boolean('requires_review').notNull().default(false),
  tracksItems: boolean('tracks_items').notNull().default(false),
});

export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  shortName: text('short_name').notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  billingDefault: text('billing_default').$type<Billing>().notNull().default('mensal'),
  deliveryTypeId: integer('delivery_type_id').references(() => deliveryTypes.id),
  /** Onde os projetos deste serviço nascem. */
  spaceId: integer('space_id'),
  active: boolean('active').notNull().default(true),
});

export type ContractStatus = 'rascunho' | 'ativo' | 'pausado' | 'encerrado';

export const contracts = pgTable('contracts', {
  id: serial('id').primaryKey(),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  title: text('title').notNull(),
  status: text('status').$type<ContractStatus>().notNull().default('ativo'),
  signedOn: date('signed_on').notNull(),
  startOn: date('start_on').notNull(),
  endOn: date('end_on'),
  closedOn: date('closed_on'),
  loyaltyMonths: smallint('loyalty_months'),
  autoRenew: boolean('auto_renew').notNull().default(false),
  adjustIndex: text('adjust_index').$type<'IPCA' | 'IGPM' | 'fixo' | 'nenhum'>(),
  adjustMonth: smallint('adjust_month'),
  billingDay: smallint('billing_day'),
  documentUrl: text('document_url'),
  soldById: integer('sold_by_id').references(() => people.id),
  previousId: integer('previous_id'),
  /** Assinatura criada no Asaas quando o cliente sugerido foi publicado. */
  asaasSubscriptionId: text('asaas_subscription_id'),
  createdAt: created(),
});

export type Signer = { name: string; email: string | null; phone: string | null; cpf: string | null; cnpj: string | null; company: string | null };

/**
 * Cliente sugerido: nasce quando um documento termina de ser assinado no
 * Autentique e espera a diretoria revisar. Publicar cria o cliente de verdade.
 */
export const handoffs = pgTable('handoffs', {
  id: serial('id').primaryKey(),
  autentiqueDocumentId: text('autentique_document_id').notNull().unique(),
  title: text('title').notNull(),
  signedOn: date('signed_on').notNull(),
  signers: jsonb('signers').$type<Signer[]>().notNull(),
  /** O que deu para ler do PDF assinado (CNPJ, valor, vencimento); vazio se o PDF não abriu. */
  extracted: jsonb('extracted').$type<ContractFacts>(),
  /** Link do PDF assinado que veio no aviso do Autentique. */
  signedUrl: text('signed_url'),
  status: text('status').$type<'pendente' | 'publicado' | 'descartado'>().notNull().default('pendente'),
  accountId: integer('account_id').references(() => accounts.id),
  contractId: integer('contract_id').references(() => contracts.id),
  /** O que foi escolhido para cobrar no Asaas ao publicar; guardado para tentar de novo. */
  billing: jsonb('billing').$type<{ billingType: 'BOLETO' | 'PIX' | 'CREDIT_CARD' | 'UNDEFINED'; firstDueOn: string; email: string | null }>(),
  /** Última recusa do Asaas ao criar cliente ou assinatura; vazio quando deu certo. */
  asaasError: text('asaas_error'),
  decidedById: integer('decided_by_id').references(() => people.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: created(),
});


export type ItemPhase = 'onboarding' | 'ongoing' | 'pausado' | 'encerrado';

/** O valor mora aqui. MRR = soma dos itens mensais ativos. */
export const contractItems = pgTable('contract_items', {
  id: serial('id').primaryKey(),
  contractId: integer('contract_id').notNull().references(() => contracts.id, { onDelete: 'cascade' }),
  serviceId: integer('service_id').notNull().references(() => services.id),
  billing: text('billing').$type<Billing>().notNull(),
  amountCents: cents('amount_cents').notNull(),
  quantity: integer('quantity').notNull().default(1),
  volumePerCycle: integer('volume_per_cycle'),
  startOn: date('start_on').notNull(),
  endOn: date('end_on'),
  phase: text('phase').$type<ItemPhase>().notNull().default('onboarding'),
  milestoneStepId: integer('milestone_step_id'),
});

export const contractChanges = pgTable('contract_changes', {
  id: serial('id').primaryKey(),
  contractId: integer('contract_id').notNull().references(() => contracts.id),
  itemId: integer('item_id').references(() => contractItems.id),
  kind: text('kind').$type<'reajuste' | 'desconto' | 'aditivo' | 'pausa' | 'retomada' | 'renovacao' | 'encerramento'>().notNull(),
  effectiveOn: date('effective_on').notNull(),
  beforeCents: cents('before_cents'),
  afterCents: cents('after_cents'),
  reasonId: integer('reason_id').references(() => taxonomyValues.id),
  note: text('note'),
  authorId: integer('author_id').notNull().references(() => people.id),
  createdAt: created(),
});

/* ============================================================================
   Trabalho (camada estilo ClickUp)
   ========================================================================= */

export const spaces = pgTable('spaces', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  position: integer('position').notNull().default(0),
});

export const spaceMembers = pgTable('space_members', {
  id: serial('id').primaryKey(),
  spaceId: integer('space_id').notNull().references(() => spaces.id, { onDelete: 'cascade' }),
  personId: integer('person_id').notNull().references(() => people.id),
});

export type StatusCategory = 'a_fazer' | 'em_andamento' | 'bloqueado' | 'concluido' | 'cancelado';

export const statusSchemes = pgTable('status_schemes', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
});

export const statuses = pgTable('statuses', {
  id: serial('id').primaryKey(),
  schemeId: integer('scheme_id').notNull().references(() => statusSchemes.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').$type<StatusCategory>().notNull(),
  position: integer('position').notNull(),
});

export const priorities = pgTable('priorities', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  tone: text('tone').$type<'gray' | 'amber' | 'red'>().notNull(),
  position: integer('position').notNull(),
});

export const taskTypes = pgTable('task_types', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  /** Tipos que o motor de rotinas procura ('tarefa', 'decisao'). Assim o nome pode mudar sem quebrar nada. */
  key: text('key').unique(),
  icon: text('icon').notNull().default('tarefa'),
  schemeId: integer('scheme_id').notNull().references(() => statusSchemes.id),
  requiresEvidence: boolean('requires_evidence').notNull().default(false),
  deliveryTypeId: integer('delivery_type_id').references(() => deliveryTypes.id),
});

export type RoutineAudience = 'responsavel' | 'gestor';

/**
 * Rotina de um serviço: a sequência de passos que a Echo segue com o cliente.
 * No máximo duas por serviço: a de quem executa (responsável pelo serviço na
 * conta) e a do gestor dessa pessoa (cobrar marcos, perguntas periódicas).
 */
export const projectTemplates = pgTable(
  'project_templates',
  {
    id: serial('id').primaryKey(),
    serviceId: integer('service_id').notNull().references(() => services.id, { onDelete: 'cascade' }),
    audience: text('audience').$type<RoutineAudience>().notNull().default('responsavel'),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('routine_per_audience').on(t.serviceId, t.audience)],
);

export type StepKind = 'passo' | 'decisao' | 'repetir';

/**
 * apos_conclusao: N dias depois que o ciclo fecha.
 * mesmo_dia: a entrega do próximo ciclo cai no mesmo dia do mês, mesmo se a anterior atrasou.
 * apos_primeira_entrega: o próximo ciclo começa N dias depois da primeira parcial, sem esperar o saldo fechar.
 */
export type Cadence = 'apos_conclusao' | 'mesmo_dia' | 'apos_primeira_entrega';

/**
 * Um passo da rotina, em ordem. Passo vira tarefa; decisão vira uma pergunta de
 * sim ou não (sim segue, não pula para outro passo ou encerra); repetir volta
 * para um passo anterior e abre o próximo ciclo. O prazo conta a partir da
 * conclusão do passo anterior (o primeiro, da assinatura).
 */
export const templateSteps = pgTable('template_steps', {
  id: serial('id').primaryKey(),
  templateId: integer('template_id').notNull().references(() => projectTemplates.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  kind: text('kind').$type<StepKind>().notNull().default('passo'),
  taskTypeId: integer('task_type_id').references(() => taskTypes.id),
  title: text('title').notNull(),
  instructionsPageId: integer('instructions_page_id'),
  checklist: jsonb('checklist').$type<Array<{ text: string; required: boolean }>>().notNull().default([]),
  assignee: text('assignee').$type<'titular' | 'pessoa'>().notNull().default('titular'),
  assigneeId: integer('assignee_id').references(() => people.id),
  delayDays: integer('delay_days').notNull().default(0),
  /** Decisão: para onde vai no "não" (vazio encerra). Repetir: para onde volta. */
  jumpToStepId: integer('jump_to_step_id'),
  /** Passo de outra rotina do mesmo serviço que precisa estar concluído antes deste começar (ex.: revisar a primeira entrega espera a entrega). */
  waitForStepId: integer('wait_for_step_id'),
  /** Ligação do passo com o ICP do cliente: montar (a tarefa abre o ICP) ou aprovar (a decisão se responde quando o ICP é aprovado). */
  icpRole: text('icp_role').$type<'montar' | 'aprovar'>(),
  endsOnboarding: boolean('ends_onboarding').notNull().default(false),
  /** Passo em paralelo: conta do mesmo ponto que o passo anterior e a rotina segue sem esperar por ele. */
  parallel: boolean('parallel').notNull().default(false),
  /** Repetir: de onde conta o próximo ciclo. */
  cadence: text('cadence').$type<Cadence>().notNull().default('apos_conclusao'),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  spaceId: integer('space_id').notNull().references(() => spaces.id),
  name: text('name').notNull(),
  accountId: integer('account_id').references(() => accounts.id),
  contractItemId: integer('contract_item_id').references(() => contractItems.id),
  status: text('status').$type<'ativo' | 'pausado' | 'concluido' | 'arquivado'>().notNull().default('ativo'),
  /** Responsável pelo serviço nesta conta. Pode não ser o dono da conta (ex.: treinamento com outra pessoa). */
  ownerId: integer('owner_id').references(() => people.id),
  startOn: date('start_on'),
  endOn: date('end_on'),
  createdAt: created(),
});

/** Documento do editor (Tiptap/ProseMirror). */
export type Doc = { type: 'doc'; content?: unknown[] };

export const tasks = pgTable(
  'tasks',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id').notNull().references(() => projects.id),
    typeId: integer('type_id').notNull().references(() => taskTypes.id),
    title: text('title').notNull(),
    description: jsonb('description').$type<Doc>(),
    statusId: integer('status_id').notNull().references(() => statuses.id),
    priorityId: integer('priority_id').references(() => priorities.id),
    assigneeId: integer('assignee_id').references(() => people.id),
    /** Um prazo só. A rotina calcula; a pessoa pode mudar. */
    dueOn: date('due_on'),
    startOn: date('start_on'),
    /** Resposta de um passo de decisão. */
    answer: text('answer').$type<'sim' | 'nao'>(),
    parentId: integer('parent_id'),
    templateStepId: integer('template_step_id').references(() => templateSteps.id),
    occurrence: integer('occurrence').notNull().default(1),
    origin: text('origin').$type<'pessoa' | 'modelo' | 'importacao' | 'agente'>().notNull().default('pessoa'),
    createdById: integer('created_by_id').notNull().references(() => people.id),
    createdAt: created(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    completedById: integer('completed_by_id').references(() => people.id),
    /** Ordem dentro da coluna do quadro. */
    rank: integer('rank').notNull().default(0),
    /** Concorrência: quem salva com versão velha recebe conflito, não sobrescreve. */
    revision: integer('revision').notNull().default(1),
  },
  (t) => [index('tasks_project').on(t.projectId), index('tasks_assignee').on(t.assigneeId)],
);

export const taskWatchers = pgTable('task_watchers', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  personId: integer('person_id').notNull().references(() => people.id),
});

export const taskDependencies = pgTable('task_dependencies', {
  id: serial('id').primaryKey(),
  beforeId: integer('before_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  afterId: integer('after_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  lagDays: integer('lag_days').notNull().default(0),
});

export const checklistItems = pgTable('checklist_items', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  required: boolean('required').notNull().default(false),
  position: integer('position').notNull().default(0),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneById: integer('done_by_id').references(() => people.id),
});

export const taskBlocks = pgTable('task_blocks', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  reasonId: integer('reason_id').notNull().references(() => taxonomyValues.id),
  waitingOn: text('waiting_on').$type<'cliente' | 'interno' | 'terceiro'>().notNull(),
  note: text('note'),
  openedById: integer('opened_by_id').notNull().references(() => people.id),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const timeEntries = pgTable('time_entries', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  personId: integer('person_id').notNull().references(() => people.id),
  on: date('on').notNull(),
  minutes: integer('minutes').notNull(),
});

export type EntityType = 'conta' | 'contrato' | 'tarefa' | 'projeto' | 'pagina' | 'contato' | 'pessoa' | 'interacao' | 'entrega' | 'organizacao' | 'lancamento' | 'recorrencia' | 'lista' | 'papel';

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').$type<EntityType>().notNull(),
    entityId: integer('entity_id').notNull(),
    authorId: integer('author_id').notNull().references(() => people.id),
    body: text('body').notNull(),
    createdAt: created(),
  },
  (t) => [index('comments_entity').on(t.entityType, t.entityId)],
);

export const attachments = pgTable('attachments', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').$type<EntityType>().notNull(),
  entityId: integer('entity_id').notNull(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  kind: text('kind').$type<'link' | 'arquivo'>().notNull().default('link'),
  uploadedById: integer('uploaded_by_id').notNull().references(() => people.id),
  createdAt: created(),
});

/* ============================================================================
   Entregas e ICP
   ========================================================================= */

export const icpVersions = pgTable('icp_versions', {
  id: serial('id').primaryKey(),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  number: integer('number').notNull(),
  status: text('status').$type<'rascunho' | 'vigente' | 'substituida'>().notNull(),
  effectiveOn: date('effective_on'),
  approvedByContactId: integer('approved_by_contact_id').references(() => contacts.id),
  approvedOn: date('approved_on'),
  evidenceUrl: text('evidence_url'),
  reason: text('reason'),
  /** Julgamento: pode ser texto (regra de ouro). */
  grayArea: text('gray_area'),
  contactsPerCompany: integer('contacts_per_company'),
  createdById: integer('created_by_id').notNull().references(() => people.id),
  createdAt: created(),
});

export const icpCriteria = pgTable('icp_criteria', {
  id: serial('id').primaryKey(),
  versionId: integer('version_id').notNull().references(() => icpVersions.id, { onDelete: 'cascade' }),
  dimension: text('dimension').$type<'segmento' | 'estado' | 'regiao' | 'porte' | 'cargo' | 'area' | 'senioridade'>().notNull(),
  operator: text('operator').$type<'incluir' | 'excluir' | 'obrigatorio'>().notNull(),
  valueId: integer('value_id').notNull().references(() => taxonomyValues.id),
});

export const icpExamples = pgTable('icp_examples', {
  id: serial('id').primaryKey(),
  versionId: integer('version_id').notNull().references(() => icpVersions.id, { onDelete: 'cascade' }),
  organizationId: integer('organization_id').notNull().references(() => organizations.id),
  verdict: text('verdict').$type<'entra' | 'fica_fora'>().notNull(),
  reason: text('reason').notNull(),
});

export const accountExclusions = pgTable('account_exclusions', {
  id: serial('id').primaryKey(),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  organizationId: integer('organization_id').notNull().references(() => organizations.id),
  reason: text('reason'),
});

export const deliveries = pgTable('deliveries', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').notNull().references(() => tasks.id),
  contractItemId: integer('contract_item_id').notNull().references(() => contractItems.id),
  typeId: integer('type_id').notNull().references(() => deliveryTypes.id),
  icpVersionId: integer('icp_version_id').references(() => icpVersions.id),
  deliveredOn: date('delivered_on').notNull(),
  declaredQty: integer('declared_qty'),
  link: text('link'),
  /** Sessão: o tema tratado. Lista: uma observação curta. */
  topic: text('topic'),
  /** O tema da lista Temas de treinamento, quando o texto casa com um valor ou apelido. */
  topicId: integer('topic_id').references(() => taxonomyValues.id),
  /** Chave gerada quando o formulário abre: o mesmo envio repetido não vira outra parcial. */
  requestKey: text('request_key').unique(),
  deliveredById: integer('delivered_by_id').notNull().references(() => people.id),
  createdAt: created(),
});

/** Cada empresa entregue, pelo CNPJ (via Organização). Deduplicação vira consulta. */
export const deliveredItems = pgTable(
  'delivered_items',
  {
    id: serial('id').primaryKey(),
    deliveryId: integer('delivery_id').notNull().references(() => deliveries.id, { onDelete: 'cascade' }),
    organizationId: integer('organization_id').notNull().references(() => organizations.id),
    contactId: integer('contact_id').references(() => contacts.id),
    status: text('status').$type<'entregue' | 'aprovado' | 'rejeitado' | 'substituido'>().notNull().default('entregue'),
    reasonId: integer('reason_id').references(() => taxonomyValues.id),
  },
  (t) => [index('delivered_org').on(t.organizationId)],
);

export const deliveryReviews = pgTable('delivery_reviews', {
  id: serial('id').primaryKey(),
  deliveryId: integer('delivery_id').notNull().references(() => deliveries.id),
  reviewerId: integer('reviewer_id').notNull().references(() => people.id),
  reviewedOn: date('reviewed_on').notNull(),
  approved: integer('approved').notNull(),
  /** Motivo principal das rejeições, da lista Motivos de rejeição. */
  reasonId: integer('reason_id').references(() => taxonomyValues.id),
  rejected: integer('rejected').notNull(),
  note: text('note'),
});

/* ============================================================================
   Financeiro
   ========================================================================= */

/** Árvore de categorias configurável. `nature` separa custo fixo de variável; `isTax` marca imposto sobre receita (DRE). */
export const finCategories = pgTable('fin_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').$type<'receita' | 'despesa'>().notNull(),
  parentId: integer('parent_id'),
  nature: text('nature').$type<'fixa' | 'variavel'>(),
  isTax: boolean('is_tax').notNull().default(false),
  position: integer('position').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

export const costCenters = pgTable('cost_centers', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').$type<'servico' | 'conta' | 'estrutura'>().notNull(),
  serviceId: integer('service_id').references(() => services.id),
  active: boolean('active').notNull().default(true),
});

export type FinAccountKind = 'banco' | 'asaas' | 'cartao' | 'caixa';

/** Onde o dinheiro está ou por onde passa. Saldo = inicial + baixas de receita − baixas de despesa. */
export const finAccounts = pgTable('fin_accounts', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').$type<FinAccountKind>().notNull(),
  openingCents: cents('opening_cents').notNull().default(0),
  openingOn: date('opening_on').notNull().defaultNow(),
  /** Cartão: dia de fechamento e de vencimento da fatura. */
  closingDay: smallint('closing_day'),
  dueDay: smallint('due_day'),
  position: integer('position').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

/** Gasto ou entrada fixa que gera um lançamento previsto por período. */
export const finRecurrences = pgTable('fin_recurrences', {
  id: serial('id').primaryKey(),
  kind: text('kind').$type<'receita' | 'despesa'>().notNull(),
  title: text('title').notNull(),
  categoryId: integer('category_id').notNull().references(() => finCategories.id),
  costCenterId: integer('cost_center_id').references(() => costCenters.id),
  finAccountId: integer('fin_account_id').references(() => finAccounts.id),
  supplierId: integer('supplier_id').references(() => organizations.id),
  accountId: integer('account_id').references(() => accounts.id),
  amountCents: cents('amount_cents').notNull(),
  frequency: text('frequency').$type<'mensal' | 'anual'>().notNull().default('mensal'),
  dayOfMonth: smallint('day_of_month').notNull().default(5),
  startOn: date('start_on').notNull(),
  endOn: date('end_on'),
  active: boolean('active').notNull().default(true),
  createdById: integer('created_by_id').notNull().references(() => people.id),
  createdAt: created(),
});

/**
 * Lançamento: previsto até ter baixas que somem o valor. Cancelar guarda motivo
 * e autor; nada se apaga. Os lançamentos gerados por contrato e por recorrência
 * são únicos por origem e mês, então gerar de novo nunca duplica.
 */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: serial('id').primaryKey(),
    kind: text('kind').$type<'receita' | 'despesa'>().notNull(),
    title: text('title').notNull(),
    categoryId: integer('category_id').notNull().references(() => finCategories.id),
    costCenterId: integer('cost_center_id').references(() => costCenters.id),
    amountCents: cents('amount_cents').notNull(),
    accrualMonth: date('accrual_month').notNull(),
    dueOn: date('due_on').notNull(),
    /** Mês de vigência da cobrança de contrato (aniversário: 15/07 a 14/08). */
    periodStart: date('period_start'),
    periodEnd: date('period_end'),
    /** Conta financeira prevista (de onde sai ou para onde entra). */
    finAccountId: integer('fin_account_id').references(() => finAccounts.id),
    accountId: integer('account_id').references(() => accounts.id),
    contractId: integer('contract_id').references(() => contracts.id),
    contractItemId: integer('contract_item_id').references(() => contractItems.id),
    supplierId: integer('supplier_id').references(() => organizations.id),
    recurrenceId: integer('recurrence_id').references(() => finRecurrences.id),
    origin: text('origin').$type<'manual' | 'contrato' | 'recorrencia' | 'importacao' | 'asaas'>().notNull().default('manual'),
    note: text('note'),
    /** Id da cobrança no Asaas (a taxa leva o sufixo ":taxa"). */
    externalId: text('external_id'),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    canceledById: integer('canceled_by_id').references(() => people.id),
    createdById: integer('created_by_id').notNull().references(() => people.id),
    createdAt: created(),
  },
  (t) => [
    index('ledger_due').on(t.dueOn),
    index('ledger_accrual').on(t.accrualMonth),
    uniqueIndex('ledger_item_month').on(t.contractItemId, t.accrualMonth).where(sql`${t.origin} = 'contrato'`),
    uniqueIndex('ledger_recurrence_month').on(t.recurrenceId, t.accrualMonth).where(sql`${t.origin} = 'recorrencia'`),
    uniqueIndex('ledger_asaas').on(t.externalId).where(sql`${t.origin} = 'asaas'`),
  ],
);

/**
 * Transferência entre contas da própria Echo: repasse do Asaas para o banco ou
 * pagamento da fatura do cartão. Muda saldos, nunca o resultado.
 */
export const finTransfers = pgTable('fin_transfers', {
  id: serial('id').primaryKey(),
  fromId: integer('from_id').notNull().references(() => finAccounts.id),
  toId: integer('to_id').notNull().references(() => finAccounts.id),
  amountCents: cents('amount_cents').notNull(),
  on: date('on').notNull(),
  note: text('note'),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  createdById: integer('created_by_id').notNull().references(() => people.id),
  createdAt: created(),
});

/** Baixa: o dinheiro que de fato se mexeu. Estorno marca, não apaga. */
export const settlements = pgTable('settlements', {
  id: serial('id').primaryKey(),
  entryId: integer('entry_id').notNull().references(() => ledgerEntries.id),
  amountCents: cents('amount_cents').notNull(),
  settledOn: date('settled_on').notNull(),
  finAccountId: integer('fin_account_id').references(() => finAccounts.id),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  createdById: integer('created_by_id').notNull().references(() => people.id),
});

/* ============================================================================
   Conhecimento (Notion e Obsidian)
   ========================================================================= */

export const environments = pgTable('environments', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind').$type<'pessoal' | 'departamento' | 'empresa'>().notNull(),
  ownerId: integer('owner_id').references(() => people.id),
  departmentId: integer('department_id').references(() => departments.id),
  /** Ordem na lista de áreas do Conhecimento. */
  position: integer('position').notNull().default(0),
});

export type PageKind = 'documento' | 'processo' | 'playbook' | 'ata' | 'decisao' | 'skill' | 'nota' | 'diario';

export const pages = pgTable(
  'pages',
  {
    id: serial('id').primaryKey(),
    environmentId: integer('environment_id').references(() => environments.id),
    parentId: integer('parent_id'),
    /** Página presa a um objeto (notas do cliente, ata da interação). */
    entityType: text('entity_type').$type<EntityType>(),
    entityId: integer('entity_id'),
    title: text('title').notNull(),
    icon: text('icon'),
    kind: text('kind').$type<PageKind>().notNull().default('documento'),
    status: text('status').$type<'rascunho' | 'em_revisao' | 'vigente' | 'descontinuada'>().notNull().default('vigente'),
    ownerId: integer('owner_id').references(() => people.id),
    reviewBy: date('review_by'),
    content: jsonb('content').$type<Doc>().notNull().default({ type: 'doc', content: [] }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedById: integer('updated_by_id').references(() => people.id),
    revision: integer('revision').notNull().default(1),
    /** Arquivada some das listas e da busca, mas continua de pé (e pode voltar). */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [index('pages_entity').on(t.entityType, t.entityId)],
);

export const pageVersions = pgTable('page_versions', {
  id: serial('id').primaryKey(),
  pageId: integer('page_id').notNull().references(() => pages.id, { onDelete: 'cascade' }),
  number: integer('number').notNull(),
  title: text('title').notNull(),
  content: jsonb('content').$type<Doc>().notNull(),
  authorId: integer('author_id').references(() => people.id),
  published: boolean('published').notNull().default(false),
  createdAt: created(),
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Arquivos que acompanham uma skill (scripts, referências, modelos), pelo caminho dentro da pasta da skill. */
export const skillFiles = pgTable(
  'skill_files',
  {
    id: serial('id').primaryKey(),
    pageId: integer('page_id').notNull().references(() => pages.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    size: integer('size').notNull(),
    content: bytea('content').notNull(),
  },
  (t) => [uniqueIndex('skill_files_path').on(t.pageId, t.path)],
);

/** Origem → destino. Gera backlinks e o grafo. */
export const mentions = pgTable(
  'mentions',
  {
    id: serial('id').primaryKey(),
    sourceType: text('source_type').$type<EntityType>().notNull(),
    sourceId: integer('source_id').notNull(),
    targetType: text('target_type').$type<EntityType>().notNull(),
    targetId: integer('target_id').notNull(),
  },
  (t) => [index('mentions_target').on(t.targetType, t.targetId), index('mentions_source').on(t.sourceType, t.sourceId)],
);

export const skills = pgTable('skills', {
  id: serial('id').primaryKey(),
  pageId: integer('page_id').notNull().references(() => pages.id),
  status: text('status').$type<'recebida' | 'em_avaliacao' | 'aprovada' | 'publicada' | 'descontinuada'>().notNull().default('recebida'),
  bundleUrl: text('bundle_url'),
  securityReview: text('security_review'),
  approvedById: integer('approved_by_id').references(() => people.id),
});

/* ============================================================================
   Camada transversal
   ========================================================================= */

export const auditLog = pgTable(
  'audit_log',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').$type<EntityType>().notNull(),
    entityId: integer('entity_id').notNull(),
    field: text('field'),
    before: jsonb('before'),
    after: jsonb('after'),
    actorId: integer('actor_id').references(() => people.id),
    origin: text('origin').$type<'humano' | 'agente' | 'sistema' | 'importacao'>().notNull().default('humano'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_entity').on(t.entityType, t.entityId)],
);

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  personId: integer('person_id').notNull().references(() => people.id),
  event: text('event').$type<'mencao' | 'atribuicao' | 'bloqueio_resolvido' | 'prazo' | 'comentario' | 'contrato_assinado'>().notNull(),
  entityType: text('entity_type').$type<EntityType>().notNull(),
  entityId: integer('entity_id').notNull(),
  title: text('title').notNull(),
  actorId: integer('actor_id').references(() => people.id),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: created(),
});

export const favorites = pgTable('favorites', {
  id: serial('id').primaryKey(),
  personId: integer('person_id').notNull().references(() => people.id),
  entityType: text('entity_type').$type<EntityType | 'visao'>().notNull(),
  entityId: integer('entity_id').notNull(),
  position: integer('position').notNull().default(0),
});
