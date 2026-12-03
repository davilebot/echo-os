# EchoOS

Gestão de projetos e segundo cérebro da Echo, feito sob medida: clientes, contratos, tarefas em quadro, lista, tabela, calendário e linha do tempo, entregas por CNPJ, ICP estruturado, páginas em blocos com menções e conexões.

Visual e componentes vêm do EchoEngagement. Modelo de dados segue a auditoria (MODELO_DE_DADOS.md).

## Rodar no computador

Precisa de Node 20 ou mais novo e PostgreSQL 16.

1. `npm install`
2. Crie o banco `echoos` e o arquivo `.env.local` com:
   `DATABASE_URL=postgres://USUARIO@localhost:5432/echoos` e `AUTH_SECRET=` (um texto aleatório longo)
3. `npm run db:push` cria as tabelas
4. `npm run db:seed` coloca os dados de demonstração (Horizonte Estúdio e Aurora Comercial)
5. `npm run dev` e abra http://localhost:3300

Acessos de demonstração (senha `echoos-demo-2026`): davi@demo.echoos (diretoria), luiz@demo.echoos (gestor), carla@demo.echoos (gestora de treinamento), rafael@demo.echoos (comercial).

## Testes

Os testes rodam contra um Postgres de verdade, com a mesma base fictícia da demonstração (Horizonte e Aurora). Cada arquivo de teste recebe uma cópia limpa dessa base e pode criar os próprios clientes fictícios com `tests/support/factory.ts`.

1. Tenha um usuário do Postgres que possa criar bancos.
2. `TEST_DATABASE_URL=postgres://USUARIO:SENHA@localhost:5432/postgres npm test`

## Em produção

Passo a passo do Easypanel em [docs/DEPLOY_EASYPANEL.md](docs/DEPLOY_EASYPANEL.md). O container aplica as migrações (`scripts/migrate.ts`), configura um banco vazio com o primeiro acesso da diretoria (`SEED_MODE=base`) e liga o app.

Mudou o `src/db/schema.ts`? Rode `npm run db:generate` e suba o arquivo novo de `drizzle/` junto, para a produção receber a mudança.
