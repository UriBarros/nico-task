# Nico Task

Central de tarefas do Diretor para os gestores das lojas, com cobrança pelo WhatsApp.

O Diretor passa a tarefa, o gestor recebe o aviso no WhatsApp e responde por lá ou pelo painel. Nas tarefas de contato fica registrado se ele **conseguiu falar ou não**, com o histórico de cada tentativa.

## Como funciona

| Quem | O que faz |
|---|---|
| **Diretor** | Cria tarefas para qualquer gestor, vê tudo e recebe o resumo do fim do dia. |
| **Gestor** | Vê só as tarefas dele, atualiza o status e registra cada tentativa de contato. |
| **WhatsApp** | Avisa quando chega tarefa nova, quando uma é concluída, e manda o resumo da manhã. |
| **Agente de IA** (opcional) | Pelo n8n, cria e atualiza tarefas por mensagem de texto ou áudio. |

Telas: Hoje, Caixa de entrada, Próximos 7 dias, Kanban, Calendário, Matriz de Eisenhower, Tríade do Tempo, Dashboard e Equipe. Tema claro e escuro, funciona no celular.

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

## Agente de IA no WhatsApp (n8n)

1. Em **Ajustes → Integração com o n8n**, clique em **Criar token para o n8n**.
2. Importe `n8n/nico-task-whatsapp.json` no seu n8n e siga o [passo a passo](n8n/LEIA-ME.md).
3. Cadastre o WhatsApp de cada pessoa em **Equipe**. É pelo número que o agente sabe quem está falando; número fora da equipe não recebe resposta.

Exemplos do que dá para mandar:

- _cria tarefa pra Ana ligar pro fornecedor amanhã_
- _minhas tarefas de hoje_
- _#12 não consegui falar, ligo de tarde_
- _#12 feito_

A API usada pelo agente está documentada em [docs/api-n8n.md](docs/api-n8n.md).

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
