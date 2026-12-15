# Subir o EchoOS no Easypanel

O Easypanel puxa o código do GitHub (repositório `davilebot/echo-os`), monta o container pelo `Dockerfile` e, a cada subida, faz sozinho três coisas: atualiza o banco, configura o banco se ele estiver vazio e liga o app. Nenhuma senha fica no código; tudo vai nas variáveis do Easypanel.

## No mesmo projeto do EchoEngagement

O EchoOS pode morar no projeto que já tem o EchoEngagement. Ele entra como **dois serviços novos**, com nomes próprios, ao lado dos que já existem:

| Serviço | De quem é | O que fazer |
| --- | --- | --- |
| `app` | EchoEngagement | **Não mexer** |
| `db` | EchoEngagement | **Não mexer**. Não use este banco para o EchoOS |
| `echoos` | EchoOS | Criar (passo 2) |
| `echoos-db` | EchoOS | Criar (passo 1) |

Por que um Postgres separado e não um banco dentro do `db` que já existe: assim um sistema nunca enxerga os dados do outro, cada um tem o próprio backup e dá para atualizar, reiniciar ou apagar um sem risco para o outro. O custo é só um pouco mais de memória na VPS.

Cuidados:
* Não mude variáveis, domínio nem fonte do serviço `app`.
* Não cole a `DATABASE_URL` do `db` do Engagement no EchoOS. A do EchoOS sempre termina em `echoos-db`.
* Use um domínio próprio para o EchoOS (por exemplo `os.echohub.com.br`), diferente do domínio do Engagement.

## 1. Banco

1. No Easypanel, abra o projeto do EchoEngagement.
2. Clique em **+ Service** e escolha **Postgres**. Nome: `echoos-db`. Crie.
3. Na tela do serviço `echoos-db`, copie a **Internal Connection URL**. Ela tem a cara de `postgres://postgres:SENHA@PROJETO_echoos-db:5432/PROJETO`, onde PROJETO é o nome do projeto no Easypanel.
4. Em **Backups**, ligue um backup diário. É a cópia de segurança de todos os dados da Echo.

## 2. App

1. No mesmo projeto, **+ Service**, escolha **App**. Nome: `echoos` (não use `app`, que é do Engagement).
2. Em **Source**, escolha **GitHub** e preencha:
   * Owner: `davilebot`
   * Repository: `echo-os`
   * Branch: `main`
   * Build Path: `/`
3. Em **Build**, escolha **Dockerfile** (arquivo `Dockerfile`).
4. Em **Environment**, cole e ajuste:

```
DATABASE_URL=a Internal Connection URL do echoos-db (passo 1)
AUTH_SECRET=um texto aleatório com pelo menos 32 caracteres
APP_URL=https://os.echohub.com.br
ADMIN_NAME=Davi
ADMIN_EMAIL=davi@echohub.com.br
ADMIN_PASSWORD=uma senha provisória com 10 caracteres ou mais
```

   * `AUTH_SECRET` assina o login. Gere com `openssl rand -base64 48` ou qualquer gerador de senha longa. Se trocar, todo mundo precisa entrar de novo.
   * `APP_URL` é o endereço do sistema, usado nos links de convite.
   * `ADMIN_*` só servem na primeira subida, com o banco vazio, para criar o seu acesso. Depois podem ser apagadas.

5. Em **Domains**, adicione o domínio (por exemplo `os.echohub.com.br`), porta **3000**, com HTTPS ligado. No seu DNS, aponte esse domínio (registro A) para o IP da VPS.
6. Se houver o campo de health check, use o caminho `/api/health`.
7. Clique em **Deploy**. Nos logs aparece `Banco atualizado.` e, na primeira vez, `Banco configurado.`

## 3. Primeiro acesso

1. Abra o endereço, entre com `ADMIN_EMAIL` e `ADMIN_PASSWORD`.
2. Clique no seu nome, no canto de baixo do menu, e troque a senha em **Minha conta**.
3. Em **Ajustes, Equipe e organograma**, clique em **Nova pessoa** para cada pessoa da equipe. O sistema gera um link de primeiro acesso; mande para a pessoa. Ela cria a própria senha e já entra.
4. Apague `ADMIN_PASSWORD` das variáveis, se quiser.

## 4. Atualizações

Ligue **Auto Deploy** no serviço do app. A cada merge na `main`, o Easypanel monta de novo e sobe. As mudanças de banco entram sozinhas, sem apagar dados.

## Asaas e Autentique (opcional)

Tudo liga por variáveis em **Environment** do serviço `echoos`. Sem elas, nada muda na tela.

```
ASAAS_API_KEY=chave do Asaas (Integrações, Chaves de API)
ASAAS_WEBHOOK_TOKEN=um texto aleatório de 32 a 255 caracteres, sem espaços
AUTENTIQUE_WEBHOOK_SEGREDO=um texto aleatório longo
# opcional, a API do Autentique é cobrada por consulta:
AUTENTIQUE_TOKEN=chave do Autentique (Configurações, API)
```

O Autentique funciona só com o webhook: o aviso já traz quem assinou e o link do PDF. Sem `AUTENTIQUE_TOKEN`, os botões **Buscar no Autentique** somem.

Gere os textos aleatórios com `openssl rand -hex 32`. O deploy aplica as migrações sozinho.

Depois do deploy, cadastre os avisos em cada serviço (troque o domínio se for outro):

* **Autentique** (Configurações, Webhooks, Adicionar endpoint): URL `https://os.echohub.com.br/api/webhooks/autentique?chave=` seguido do `AUTENTIQUE_WEBHOOK_SEGREDO`; formato JSON; tipo Documento; marque só `document.finished`. Não precisa ligar "Autenticação" (é do plano Pro).
* **Asaas** (Integrações, Webhooks): URL `https://os.echohub.com.br/api/webhooks/asaas`; Token de autenticação igual ao `ASAAS_WEBHOOK_TOKEN`; eventos de cobrança. Ative a fila.

O que aparece:

* **Clientes**, no topo (só diretoria): "Contratos assinados para revisar". Cada contrato assinado no Autentique vira um cliente sugerido, preenchido com o que o EchoOS lê do PDF (CNPJ, cidade, valor, dia e primeiro vencimento, vigência, contatos). **Revisar** abre o cadastro; **Publicar e cobrar no Asaas** cria o cliente, as rotinas, os contatos e a assinatura no Asaas. O botão **Buscar no Autentique** pega o que o webhook perdeu.
* **Financeiro, Receber**: botão **Sincronizar com o Asaas**, e os pagamentos chegam sozinhos pelo webhook.
* No contrato do cliente, **Buscar no Autentique** liga o PDF assinado.

Ao publicar um cliente que já tem assinatura ativa no Asaas, o EchoOS adota essa assinatura em vez de criar outra. Com duas ou mais, não cria nada e avisa.

Para testar no sandbox do Asaas, use também `ASAAS_API_URL=https://api-sandbox.asaas.com/v3` com a chave do sandbox.

## Bom saber

* O banco começa limpo, só com a configuração da Echo: papéis, times, listas, os serviços com as rotinas e as categorias do financeiro. A base de demonstração (Aurora, Horizonte) é só para testes no computador.
* O repositório está público: qualquer pessoa vê o código, mas não vê dados nem senhas. Se for deixar privado, conecte o GitHub em **Settings, GitHub** do Easypanel para ele conseguir puxar.
* Quem esquece a senha: a diretoria gera um **Link de nova senha** na tela de Equipe.
