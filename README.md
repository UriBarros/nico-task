# to-do · Task.ia

Tarefas do Diretor para os gestores das lojas, com cobrança pelo WhatsApp.

O Diretor passa a tarefa, o gestor recebe o aviso no WhatsApp e responde por lá ou pelo painel. Em cada tarefa ele marca se **resolveu ou não** e escreve como foi; tudo fica no histórico.

## Como funciona

| Quem | O que faz |
|---|---|
| **Diretor** | Cria tarefas para qualquer gestor, vê tudo e recebe o resumo do fim do dia. |
| **Gestor** | Vê só as tarefas dele e marca se resolveu ou não, contando como foi. |
| **WhatsApp** | Avisa quando chega tarefa nova, quando uma é concluída, e manda o resumo da manhã. |
| **Clientes** | Faturamento, pedidos, líquido, próximo repasse e cancelamentos de cada cliente, vindos do Nico. O Diretor vê todos; cada gestor, só os clientes dele. |
| **Ray** (assistente com IA) | Pelo chat do site (botão no canto inferior direito) ou pelo WhatsApp, vê, cria e atualiza tarefas conversando. Usa o Claude, da Anthropic. |

Telas: Dashboard, Tarefas (uma lista separada por prazo, com visão em Kanban e Calendário), Agenda de visitas, Clientes, Pauta da reunião, Atividade, Equipe e Ajustes. Tema claro e escuro, funciona no celular.

## Começar

Precisa do [Node.js](https://nodejs.org) 22.13 ou mais novo.

```bash
npm install
npm run dev
```

Abra http://localhost:5176, crie a conta do Diretor e cadastre os gestores em **Equipe**.

## Colocar no ar

Copie `.env.example` para `.env`. Cada variável está explicada no próprio arquivo; as principais:

| Variável | Para quê |
|---|---|
| `APP_URL` | Endereço público do painel, ex.: `https://tarefas.suaempresa.com.br` |
| `TRUST_PROXY` | `1` quando estiver atrás de Nginx, Caddy, Traefik ou Cloudflare |
| `TZ_OPERACAO` | Fuso que define o "hoje" e a hora dos resumos (padrão `America/Fortaleza`) |

**Com Docker:**

```bash
docker build -t nico-task .
docker run -d --name nico-task -p 4190:4190 -v nico-task-dados:/app/data --env-file .env nico-task
```

**Sem Docker:**

```bash
npm ci
npm run build
npm start
```

O painel abre na porta `4190`. Coloque um proxy com HTTPS na frente.

## Conectar o WhatsApp

Funciona com **Evolution Go**, **UAZAPI** ou **Evolution API v2**.

1. Como Diretor, abra **Ajustes → WhatsApp** e escolha o provedor.
2. Preencha o endereço do servidor e o **token da instância**.
   Na Evolution Go, use o token da instância, não a `GLOBAL_API_KEY`.
3. Clique em **Salvar e verificar** e depois em **Enviar teste para o meu WhatsApp**.

O token fica cifrado no banco e nunca volta para o navegador.

## Ray: assistente com IA (site e WhatsApp)

A Ray roda dentro do próprio to-do: não precisa de n8n.

1. Crie uma chave em console.anthropic.com → API Keys e cole em **Ajustes → Ray** (ou use `ANTHROPIC_API_KEY` no `.env`). A chave fica cifrada no banco.
2. Pronto: o chat do site (botão no canto inferior direito) já responde.
3. Para o WhatsApp: copie o **endereço do webhook** em **Ajustes → Ray** e cole no webhook da instância (Evolution Go, UAZAPI ou Evolution API), com o evento de mensagens ligado.
4. Cadastre o WhatsApp de cada pessoa em **Equipe**. É pelo número que a Ray sabe quem está falando; número fora da equipe não recebe resposta.

A Ray usa o modelo `claude-opus-5-5`, com a troca automática de modelo da Anthropic caso um pedido seja recusado pelo filtro de segurança. Imagens e PDFs mandados no WhatsApp são lidos; áudio ainda não (ela pede para escrever).

O fluxo do n8n em `n8n/` continua disponível como alternativa ([passo a passo](n8n/LEIA-ME.md)), mas não use os dois no mesmo número.

Exemplos do que dá para mandar:

- _cria tarefa pra Ana ligar pro fornecedor amanhã_
- _minhas tarefas de hoje_
- _#12 não resolvi, o gerente não estava; volto de tarde_
- _#12 resolvi, levei nas três lojas_

A API para sistemas externos (como o n8n) está documentada em [docs/api-n8n.md](docs/api-n8n.md).

## Clientes: financeiro vindo do Nico

Os números da aba **Clientes** vêm da API do Nico (a plataforma de lojas iFood e 99Food).

1. No Nico, em **API › Minhas chaves**, crie uma chave com os acessos **Lojas e restaurantes**, **Relatórios** e **Financeiro**.
2. Cole o endereço do Nico e a chave em **Ajustes → Nico** (ou use `NICO_API_URL` e `NICO_API_KEY` no `.env`). O to-do confere a chave antes de salvar; ela fica cifrada no banco.
3. Em **Clientes**, o Diretor clica no lápis de cada cliente, marca os gestores e escolhe o restaurante do Nico. Na primeira vez, os gestores já vêm marcados pela agenda de visitas.

Período: mês atual (padrão), mês anterior ou últimos 7 dias. Faturamento e pedidos somam iFood e 99Food; líquido e repasse são só do iFood, nas lojas com o app de Finanças liberado. Os números ficam 15 minutos em cache para não gastar o limite da chave.

## Manutenção

- **Backup:** copie a pasta `data/` com o servidor parado. Ela guarda o banco e a `.secret.key`, que abre o token do WhatsApp salvo.
- **Gestor esqueceu a senha:** o Diretor redefine em **Equipe → Senha**.
- **Diretor esqueceu a senha:** no servidor, rode `npm run redefinir-senha -- email-do-ceo`.
- **Testes:** `npm test` e `npm run typecheck`.

> A pasta `data/` e o arquivo `.env` guardam dados reais. Eles ficam fora do git pelo `.gitignore`; nunca os envie para o repositório.

## Estrutura

| Pasta | O que tem |
|---|---|
| `src/` | Painel (React) |
| `server/` | API e avisos (Express + SQLite) |
| `n8n/` | Fluxo do agente de IA e o passo a passo |
| `docs/` | API para o n8n |
| `testes/` | Testes automáticos |

## Licença

[MIT](LICENSE). O visual é baseado no [ZapFlow OS](docs/LICENCA-ZAPFLOW.txt) (MIT, © 2026 Matheus Mongarde).
