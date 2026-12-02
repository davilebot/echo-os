# Subir o EchoOS no Easypanel

O Easypanel puxa o código do GitHub (repositório `davilebot/echohub-workspace`, pasta `apps/echoos`), monta o container pelo `Dockerfile` e, a cada subida, faz sozinho três coisas: atualiza o banco, configura o banco se ele estiver vazio e liga o app. Nenhuma senha fica no código; tudo vai nas variáveis do Easypanel.

## 1. Banco

1. No Easypanel, abra (ou crie) o projeto, por exemplo `echo`.
2. Clique em **+ Service** e escolha **Postgres**. Nome: `echoos-db`. Crie.
3. Na tela do serviço, copie a **Internal Connection URL**. Ela tem a cara de `postgres://postgres:SENHA@echo_echoos-db:5432/echo`.
4. Em **Backups**, ligue um backup diário. É a cópia de segurança de todos os dados da Echo.

## 2. App

1. **+ Service**, escolha **App**. Nome: `echoos`.
2. Em **Source**, escolha **GitHub** e preencha:
   * Owner: `davilebot`
   * Repository: `echohub-workspace`
   * Branch: `main`
   * Build Path: `/apps/echoos`
3. Em **Build**, escolha **Dockerfile** (arquivo `Dockerfile`).
4. Em **Environment**, cole e ajuste:

```
DATABASE_URL=postgres://postgres:SENHA@echo_echoos-db:5432/echo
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

## Bom saber

* O banco começa limpo, só com a configuração da Echo: papéis, times, listas, os serviços com as rotinas e as categorias do financeiro. A base de demonstração (Aurora, Horizonte) é só para testes no computador.
* O repositório está público: qualquer pessoa vê o código, mas não vê dados nem senhas. Se for deixar privado, conecte o GitHub em **Settings, GitHub** do Easypanel para ele conseguir puxar.
* Quem esquece a senha: a diretoria gera um **Link de nova senha** na tela de Equipe.
