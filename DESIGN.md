---
name: to-do · Task.ia
colors:
  fundo: "#f6f7f9"
  superficie: "#ffffff"
  rebaixo: "#eef0f4"
  tinta: "#111318"
  tinta-2: "#525866"
  tinta-3: "#666c7a"
  linha: "#e6e8ee"
  linha-forte: "#d5d9e2"
  acao: "#111318"
  acao-texto: "#ffffff"
  ok: "#2f7d4f"
  alerta: "#a8501b"
  erro: "#b0302a"
  info: "#2f5fa8"
  dark-fundo: "#111215"
  dark-superficie: "#1c1e24"
  dark-tinta: "#f5f6f8"
  dark-acao: "#d8f852"
---

# Design System: to-do · Task.ia

As partes 1 a 5 descrevem **o que o código tem hoje**. Os tokens ficam no começo de `src/styles.css` e os componentes em `src/components/`. A parte 6 traz **as regras que valem daqui pra frente**: onde o código divergir delas, a regra manda e a tela é ajustada quando for mexida. A parte 7 é a rotina de verificação, obrigatória.

## 1. Atmosfera

Mesa de ferramenta neutra. As superfícies são brancas e nítidas sobre um cinza frio. A ação é carvão no tema claro e verde-lima no escuro. Os pastéis aparecem só em chips e na cor de cada pessoa. A letra é uma família só, a Plus Jakarta Sans: firme nos títulos e leve no texto.

O público é o Diretor, que acompanha a equipe no computador, e os gestores de loja, que atualizam as tarefas no celular entre um atendimento e outro, com pressa. A pergunta que o painel responde em 5 segundos: o que está atrasado e quem eu cobro.

Travas:
- Sem vidro, sem gradiente, sem glow, sem roxo-azul.
- Estados em tons sujos, nunca o arco-íris saturado do Tailwind.
- Nada de faixa de cartões de número com ícone em quadradinho.

Temas: claro (padrão) e escuro, trocados pelo `data-theme` no `<html>`. O escuro tem tokens próprios; não é o claro invertido.

Base visual: ZapFlow OS (MIT). O crédito está em `docs/LICENCA-ZAPFLOW.txt`.

## 2. Cores e papéis

Use sempre o token, nunca o hex solto.

| Token | Claro | Escuro | Papel |
|---|---|---|---|
| `--fundo` | `#f6f7f9` | `#111215` | fundo da página |
| `--superficie` | `#ffffff` | `#1c1e24` | painéis e cartões |
| `--rebaixo` | `#eef0f4` | `#242730` | campos, trilhos, áreas afundadas |
| `--tinta-1` / `-2` / `-3` | `#111318` / `#525866` / `#666c7a` | `#f5f6f8` / `#a1a7b3` / `#8a909c` | texto principal, secundário, apoio |
| `--linha` / `-forte` | `#e6e8ee` / `#d5d9e2` | `#2a2d37` / `#3a3f4d` | divisórias |
| `--acao` (+ `-suave`, `-texto`) | `#111318` | `#d8f852` | botão principal, número-herói, item ativo |
| `--foco` | `#111318` | `#d8f852` | anel de foco |
| `--ok` / `--alerta` / `--erro` / `--info` | `#2f7d4f` / `#a8501b` / `#b0302a` / `#2f5fa8` | `#74c493` / `#e59a62` / `#e8807a` / `#8aa8dc` | só estado |
| `--prio-*` | baixa, média, alta e urgente em azul, mostarda, laranja e tijolo, todos sujos | | só prioridade |

`--tinta-3` dá pelo menos 4,5:1 sobre o `--rebaixo` nos dois temas. Não clareie.

**Cor por pessoa:** `av-0` a `av-4` saem dos pastéis (`--pastel-*-soft` de fundo, `--pastel-*-ink` de texto) e são escolhidas pelo id. É identidade, nunca estado.

## 3. Tipografia

- **Plus Jakarta Sans Variable** em tudo: título em 700–750 com tracking de −0,02 a −0,04em, texto em 400–650.
- **Mono do sistema** só para código e chaves (`code`).
- Corpo de 15px. Apoio e ajuda de 13,5–14px. Rótulo de 12px em maiúsculas com +0,06 a +0,08em. Nada abaixo de 12px, exceto as quatro exceções com o porquê escrito no CSS: bolinha de contador, iniciais do avatar pequeno e calendário no celular.
- Números sempre `tabular-nums` (classe `.num`).
- Fora da escala, de propósito: o número do instrumento (28px).

## 4. Componentes

- **Botão:** 40px no computador e 44px no celular, raio `--raio-controle` (12px). Variantes: ação (cheio), quieto (contorno), perigo.
- **Campo:** mesma altura e raio do botão, fundo `--superficie`, borda `--linha`, e o foco pinta a borda e o anel de `--foco`.
- **Painel:** raio `--raio-card` (20px), borda de 1px **e** sombra quase invisível (`--sombra-card`). Cabeçalho com `h2` à esquerda e nota à direita. Nunca painel dentro de painel.
- **Chip / selo:** pílula de 12px com fundo suave e tinta do mesmo tom.
- **Instrumentos** (`<Instrumentos>` em `Kit.tsx`): números de apoio sem caixa e sem ícone, em linha e separados por fio (Pauta da reunião).
- **Tabela:** cabeçalho em rótulo maiúsculo, número alinhado à direita, linha inteira clicável.
- **Gaveta:** a tarefa abre numa gaveta lateral. Modal só para criar e confirmar.
- **Estado vazio:** diz o que vai aparecer ali e como fazer aparecer.

## 5. Layout

- Barra lateral de 274px (92px recolhida), que vira gaveta até 1024px.
- Espaço em base 8, com 4px só dentro de componente pequeno.
- Ritmo: 16px quando o assunto continua e 32px quando muda (Dashboard).
- Camadas numa escala só: `--camada-barra` 10, `-menu` 20, `-flutuante` 30, `-gaveta` 40, `-modal` 50, `-popover` 60, `-aviso` 70.
- Movimento de 120 a 260ms em propriedades específicas. Toda animação some com `prefers-reduced-motion`. A logo animada é a única animação contínua, por decisão de marca.

## 6. Regras daqui pra frente

### 6.1 Moldura igual em toda tela
Título, uma linha de subtítulo e, à direita na mesma linha, os controles (busca, filtro de pessoa, filtro de cliente, tema). No celular os controles descem em duas linhas: os filtros lado a lado, depois a busca e o tema.

### 6.2 Miolo diferente em cada tela
Cada tela tem uma estrutura dominante (tabela 6.8). Duas telas com a mesma forma é reprovação. Antes de criar uma tela, escreva: `Estrutura dominante: X. Por quê: Y.`

### 6.3 Números
O número que manda na tela é grande e fica sozinho. Os de apoio viram instrumento: rótulo pequeno em maiúsculas, número `tabular-nums` e um detalhe curto. Comparação cabe em uma linha.

### 6.4 Pouca coisa por tela
O usuário pediu o mais simples possível: cada tela mostra só o que leva a uma ação. Gráfico, número de enfeite, resumo repetido e aba que mostra a mesma tarefa de novo não entram. Classificação que ninguém preenche (como foram a Matriz de Eisenhower e a Tríade do Tempo) também não. A cor de ação aparece em botão principal e item ativo.

### 6.5 Ícones
Só `lucide-react`, com traço uniforme. Emoji como ícone, nunca; no texto de uma tarefa, o conteúdo é da pessoa.

### 6.6 Pouco texto
Onde cabe um número, um selo ou um botão, não vai parágrafo.

### 6.7 Acessibilidade e responsivo
- Contraste AA (4,5:1 no texto, 3:1 no elemento grande) nos dois temas.
- Funciona a 360px sem rolagem horizontal.
- Toque de pelo menos 44px. O círculo de concluir tem 20px de desenho e 44px de área.
- Foco visível com 2px de `--foco`.

### 6.8 Estrutura dominante de cada tela

| Tela | Estrutura dominante | Por quê |
|---|---|---|
| Dashboard | Lista do que pede atenção, depois a tabela da equipe (só Diretor e Desenvolvedor) e a de clientes | O Diretor abre para saber o que cobrar e de quem; nada além disso |
| Tarefas | Uma lista só, separada por prazo: Atrasadas, Hoje, Próximos 7 dias, Depois, Sem prazo, Aguardando cliente | Cada tarefa aparece num lugar só; tarefa é linha que se marca, não cartão |
| Kanban | Colunas por status | Arrastar é mudar o status |
| Calendário | Grade do mês | Prazo é data |
| Agenda de visitas | Tabela com o dia em linha e manhã, tarde e noite em coluna (no celular, cada dia vira um bloco com os três turnos) | É o desenho da aba de agenda das planilhas, e visita se marca por dia e turno; no Mês só entram os dias com visita |
| Clientes | Extrato por cliente: cada linha é um cliente, com o faturamento em destaque e líquido, repasse e cancelados ao lado (no celular os blocos descem) | O gestor abre no celular, na loja, para saber quanto vendeu e quanto vai cair; em lista isso cabe a 360px sem rolagem lateral, o que uma tabela de sete colunas não faz |
| Pauta da reunião | Pauta por gestor (prontuário) | A reunião anda pessoa por pessoa; a tela não marca reunião nem mexe na agenda |
| Atividade (só Diretor e Desenvolvedor) | Linha do tempo agrupada por dia, a mais nova em cima | A pergunta é "o que aconteceu e quem fez", e isso se lê em ordem de tempo |
| Equipe | Cartões de pessoa | Pessoa é coisa que se move junto (contato, números, ações) |
| Ajustes e Meu perfil | Formulário em seções | É configuração, não leitura |

## 7. Rotina de verificação visual

Obrigatória em toda tarefa que mexe em tela. Só commitar depois de passar.

1. Varredura sem ERRO: `node <pasta-da-skill-cara-propria>/scripts/varredura.mjs .`
2. Subir uma cópia de teste com banco descartável: `NICO_DATA_DIR` apontando para uma pasta fora do projeto e `NICO_WHATSAPP_FALSO=1`. Nunca use o banco real nem crie usuário de teste em produção.
3. Criar a primeira conta e alguns gestores e tarefas de exemplo. A senha fica fora do git.
4. Abrir a tela mexida em 360, 390 e 1440px, no claro e no escuro.
5. Rodar o `scripts/medir-no-navegador.js` da skill no console. A meta é zero contraste ruim, zero rolagem horizontal e toque de 44px no celular. A rolagem lateral se confere com `innerWidth === visualViewport.width` no celular: elemento absoluto que escapa de uma área com rolagem estica a página sem aparecer no `scrollWidth` do body.
6. Comparar com a parte 6 e com a lista anti-IA da skill.
7. Corrigir e repetir até não sobrar falha. Prints não vão para o repositório.
