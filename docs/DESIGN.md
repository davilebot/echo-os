# DESIGN.md — Echo Engagement

Aprovado pelo Davi em 31/out/2026, a partir da tela Hoje
(`docs/prototipo-hoje.html`; publicado em
https://claude.ai/artifact/7pCwThzubzgW6gCK4tsgGu). Este arquivo é a regra; o
protótipo é o exemplo. Na Fase 1 os dois vão para o repositório novo.

## A ideia em uma frase

**O design system da Echo, com o acabamento da Apple.** As cores, o botão, as
fontes, o cartão e a escala de raio continuam os da Echo
(`src/app/globals.css` e `src/components/ui.tsx` da ferramenta atual, com os
mesmos valores). Da Apple (WWDC25, "Get to know the new design system") entram a
forma concêntrica, a navegação em vidro sobre o conteúdo, a barra sem traço, a
ação de destaque em cápsula e a folha que nasce do botão.

As skills de design (Interface Design, Taste, Impeccable, diretrizes da Vercel)
servem de **freio contra vício de vibe coding**, não de direção visual. Quando
uma regra delas bate de frente com a Echo ou com a Apple, vence a Echo, depois
a Apple. Exemplo: a Taste proíbe vidro e rótulo em versalete; aqui os dois
ficam, porque são da Apple e da Echo.

## O que foi decidido na conversa (e por quê)

| Decisão | Motivo |
|---|---|
| A base é a Echo, não uma direção nova | As três direções novas da Fase 0 foram recusadas: tinham a cara das skills, não a da Echo |
| Ícone de canal **neutro** (círculo branco, traço cinza, sombra curta) | Ladrilho colorido por canal (estilo Ajustes do iPhone) foi testado e recusado |
| Cor só para estado: teal = agora (passo atual, foco, ação); azul = na cadência e respondeu (este com a bolinha que pulsa); lilás = esperando início; verde = ganha; vermelho = perdida/atrasada; âmbar = abaixo do ritmo; cinza = sem prospecção | A cor tem de dizer alguma coisa; canal não é estado. O teal no "respondeu" se confundia com o verde do ganho, e o lilás é o "esperando início" a que o time está acostumado (Davi, 31/out) |
| A fila é **um cartão por etapa**, 12 px entre eles, título numa faixa dentro do cartão | Rótulo solto fora do cartão com 24 px separava demais; tudo num cartão só juntava demais |
| Ordem fixa: 1 Primeiro contato › 2 Responderam › 3 Para hoje | É a ordem de trabalho do SDR |
| Atrasada fica **dentro** de "Para hoje", no topo, com selo vermelho "atrasada há N dias" | Sinalizar em vez de criar mais uma seção |
| Atividade extra aparece **no horário marcado**, com selo "Extra" e a nota de quem marcou | Ainda em aberto: o Davi achou estranha no fim da lista. Ajustar ao implementar |
| Sem frase de ajuda nas faixas das etapas | O nome da etapa basta |
| "Iniciar novos leads" é a estrutura da ferramenta atual (`PullLeadsCard`): quantos, de quais cadências, previsão | Escolher a cadência de onde puxar é essencial; a meta sugere, não limita |
| O automático diz quanto mandou; **nunca** quantas falharam | Falha por número inválido é só do dono, no Console, enquanto o produto está em validação |
| **Cadência**, não "Régua" | É a palavra do time. A unificação de Sequência + Cadência continua; o nome é Cadência |
| Barra lateral | Escolha do Davi (seção 19 do plano) |
| **Automático**, não "o robô" | Na tela, o passo que sai sozinho é "Automático"; "o robô" soava esquisito (Davi, 31/out) |

## Cor

As três rampas da Echo, valores idênticos aos do código atual.

```css
/* Neutros */
--slate-50:#f7f8f9; --slate-100:#eff1f3; --slate-200:#e3e6e9; --slate-300:#cdd2d8; --slate-400:#98a0aa;
--slate-500:#6b7480; --slate-600:#4d5661; --slate-700:#383f48; --slate-800:#262b32; --slate-900:#14171b;
/* Chumbo: superfícies escuras, nunca preto puro */
--ink-500:#4d545e; --ink-600:#3b414a; --ink-700:#2d323a; --ink-800:#23272e; --ink-900:#1b1f24; --ink-950:#14171b;
/* Teal da marca */
--brand-50:#e6fffb; --brand-100:#c7fff7; --brand-200:#9bfdf0; --brand-300:#6afeed; --brand-400:#3bfde7;
--brand-500:#22efd6; --brand-600:#14d8c0; --brand-700:#0fb8a4; --brand-800:#0b8c7e; --brand-900:#0a6f65;
```

Papéis (o que as telas usam; nunca a rampa direto):

| Papel | Claro | Escuro |
|---|---|---|
| `--canvas` (fundo da área de trabalho) | `#f2f4f6` + brilho teal radial a 7,5% no topo | `#101317` |
| `--surface` (cartão) | `#ffffff` | `#171b20` |
| `--sunken` (faixa, bloco interno, campo) | slate-50 | `#1d2228` |
| `--selected` (linha selecionada) | slate-100 | `#232930` |
| `--text` / `-2` / `-3` / `-4` | slate-900 / 600 / 500 / 400 | `#eef0f2` / `#c3c9d0` / `#98a0aa` / `#6b7480` |
| `--pri-bg` / `--pri-text` (botão principal) | ink-800 / brand-400 | brand-400 / `#0f1215` (inverte) |
| `--accent` (texto de estado) | brand-800 | brand-400 |
| `--accent-mark` (passo de agora, barra feita) | brand-600 | brand-400 |
| `--pending` (barra: na fila) | brand-100 | teal a 22% |
| `--warn` | amber-700 | `#f5b454` |
| `--bad` / `--red-soft` | red-700 / `#fef2f2` | `#f08a8a` / vermelho a 12% |
| `--blue` / `--blue-soft` / `--blue-mark` (na cadência, respondeu) | sky-700 / sky-50 | `#7cc4f4` / azul a 12% |
| `--lilac` / `--lilac-soft` / `--lilac-mark` (esperando início) | violet-700 / violet-50 / violet-500 | `#c4b5fd` / lilás a 14% / `#a78bfa` |

O escuro é novo (a Echo não tinha) e sai da rampa do chumbo.

## Tipo

- **Inter** no texto (13,5 px de corpo), com `cv02 cv03 cv04 cv11`.
- **Bricolage Grotesque** nos títulos e no número de destaque.
- Título da tela: Bricolage **28 / 700**, `-0.035em` (o título grande da Apple).
- Número de destaque: Bricolage 34 / 600, um por tela.
- Título de cartão e faixa: Inter 13,5 / 600.
- Linha de apoio: Inter 12, `--text-3`.
- Rótulo de seção: Inter 11 / 500, versalete, `0.12em` (`.label-caps` da Echo).
- `tabular-nums` em tudo que conta, mede ou muda.
- Pendente de decisão: a fonte do sistema da Apple (SF) no lugar da Inter.

## Forma

Escala da Echo: **8 · 10 · 14 · 18 · 24**. Regra da Apple: o raio de dentro é o
de fora menos a margem.

| Peça | Raio | Conta |
|---|---|---|
| Janela modal (folha) | 24 | — |
| Cartão, barra lateral | 18 | — |
| Linha da lista | 12 | 18 − 6 de margem |
| Bloco interno do cartão, controle | 10 | 18 − 8 de margem |
| Botão pequeno, selo de tecla | 8 / 5 | — |
| Ação de destaque, selo, chip, botão redondo | cápsula | altura ÷ 2 |

**Uma cápsula por tela**, para a ação que a tela existe para fazer ("Executar a
fila"). O resto é retangular, nos tamanhos da Echo: 38, 32 e 28 de altura.

## Profundidade e camadas

- **Conteúdo é opaco**: cartão branco com
  `0 1px 2px rgba(20,23,27,.045), 0 8px 26px -14px rgba(20,23,27,.18)` e anel
  de 1px a 7%. No escuro, só o anel.
- **Navegação é vidro**: barra lateral (inset 8 px, raio 18), barra de abas do
  celular, botão de ferramenta redondo (o sino), menus.
  `rgba(255,255,255,.58)`, `blur(28px) saturate(1.9)`, anel de 1px e brilho de
  1px no topo. Escuro: `rgba(27,31,36,.56)`.
- **Nunca** vidro sobre vidro, nem vidro no conteúdo.
- **Cabeçalho sem traço**: gruda no topo com o fundo a 78% e desfoque; o limite
  é um degradê curto de 14 px quando a lista passa por baixo.
- **Modal escurece** o fundo (`rgba(20,23,27,.3)`); trabalho paralelo (ficha ao
  lado da lista) não.
- **Nasce do botão**: folha e menu crescem a partir de quem os abriu, de 96%
  para 100% com opacidade, em 180 a 260 ms, curva `cubic-bezier(.22,1,.36,1)`.
  Saída mais rápida que a entrada.

## Componentes do domínio

- **Barra lateral**: marca "echo" com o arco teal, seletor de empresa, busca com
  ⌘K, as seis áreas (Hoje, Conversas, Pessoas, Cadências, Funil, Resultados),
  Ajustes e a pessoa embaixo. Item ativo em preenchimento cinza de 7%, ícone em
  teal. Contador cinza; contador que pede ação em cápsula chumbo com teal.
- **Cartão de progresso**: faixa de cima com "Você está prospectando N leads e
  existem M disponíveis" + "Iniciar novos leads"; barra com feitas (teal), na
  fila (teal claro), vazio até a meta e o traço do ritmo pelo horário; quadro do
  objetivo diário ao lado; rodapé com o que o robô mandou.
- **Etapa da fila**: cartão com faixa `--sunken` em cima (número em círculo,
  nome, contagem; na etapa atual o número fica chumbo com teal).
- **Linha da fila**: ícone do canal (círculo neutro) · nome e cargo/empresa ·
  trilho da cadência e passo · quando (ou selo) · ação do canal. Separador
  recuado depois do ícone; some no hover e na seleção.
- ~~**O trilho da cadência**~~ (círculo = pessoa, quadrado = robô, bolinhas
  por passo): **recusado pelo Davi em 31/out**, na proposta de Cadências. "O
  pessoal não vai entender o que é; parece mais sujeira do que ajuda." Quem faz
  vai escrito (selo "Automático"), e o andamento, em texto ("passo 3 de 8").
  O componente `Trail` e o protótipo de Hoje ainda usam o trilho: rever na
  Fase 4.
- **Selos**: teal com ponto (respondeu; o ponto pulsa só no mais recente),
  vermelho (atrasada), cinza (Extra).
- **Iniciar novos leads**: folha modal com "Preencher" até o objetivo, campo de
  quantos, tabela de cadências (marcar, selecionados / disponíveis, atividades
  hoje) e previsão em barras dos próximos dias úteis.
- **Celular**: a barra lateral vira barra de abas flutuante em vidro; as linhas
  quebram em duas, e o selo de atrasada continua visível.

## Movimento

Curto e com motivo. Hover 120–150 ms; apertar encolhe 1,5%; folha e menu 180–260 ms.
Nada anima em ação repetida o dia inteiro (J/K na fila, ⌘K). Respeita
`prefers-reduced-motion`.

## Freios (o que as skills checam em toda tela)

Um foco por tela; cor só com significado; todos os estados (hover, foco,
desabilitado, vazio, carregando, erro); dados realistas; contraste AA; alvo de
toque de 40 px no celular; sem emoji, sem gradiente decorativo, sem ícone em
quadrado colorido; números que fecham entre si (o que aparece duas vezes é uma
variável só).
