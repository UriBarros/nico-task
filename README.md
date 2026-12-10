# Central de Tarefas IA (Nico Task)

Gestão das demandas que o CEO passa para os gestores das lojas: quem tem o quê, para quando, se foi feito e, nas tarefas de contato, **se conseguiu falar ou não** — com histórico de cada tentativa. Funciona no painel (computador e celular) e pelo **WhatsApp**, com um agente de IA no n8n.

## O que tem

- **Papéis**: o **CEO** vê tudo, cria e passa tarefas para qualquer gestor e acompanha cada um. O **gestor** vê só as tarefas dele (as que recebeu ou criou), atualiza o status e registra o andamento.
- **Telas**: Hoje · Caixa de entrada · Próximos 7 dias · Todas · Kanban · Calendário · Matriz de Eisenhower (Produtividade) · Tríade do Tempo · Dashboard · Equipe · Ajustes · Meu perfil.
- **Tarefa**: título, detalhes, responsável, prazo e início, prioridade, importante/urgente, foco de hoje, esfera da Tríade, etiquetas, checklist e **andamento** (comentários e tentativas "Conseguiu falar" / "Não conseguiu", com contagem).
- **Código curto** em toda tarefa (`#12`), para falar dela pelo WhatsApp.
- **Avisos no WhatsApp** (Evolution Go, UAZAPI ou Evolution API, conectados em **Ajustes**), mandados pelo próprio servidor: tarefa nova para o gestor, conclusão para o CEO, resumo da manhã de cada gestor e resumo do fim do dia para o CEO. Liga e desliga em **Ajustes**.
- **API v1 com token** para o n8n (`docs/api-n8n.md`) e o fluxo pronto em `n8n/` (veja `n8n/LEIA-ME.md`).
- Atalhos: **N** nova tarefa · **/** buscar · **Esc** fecha.
- Tema claro e escuro, menu em gaveta no celular.

## Rodar no computador

Precisa do **Node.js 22.13 ou mais novo** (o banco usa o SQLite que já vem no Node).

```powershell
npm install
```

```powershell
npm run dev
```

Abra http://localhost:5176. Na primeira vez ele pede para **criar a conta do CEO**. Depois, em **Equipe**, cadastre os gestores (e-mail, senha provisória e o WhatsApp de cada um).

Na primeira conta entram 3 tarefas de exemplo; pode apagar.

## Rodar em produção (VPS)

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
npm start
```

O painel e a API ficam em `http://127.0.0.1:4190`. Coloque atrás de um proxy com HTTPS (Nginx, Caddy, Traefik) e configure o `.env`:

| Variável | Para quê |
|---|---|
| `PORT` / `HOST` | Porta e endereço (padrão `4190` / `127.0.0.1`). Em Docker ou atrás de proxy em outra máquina: `HOST=0.0.0.0`. |
| `APP_URL` | Endereço público do painel, ex.: `https://tarefas.suaempresa.com.br`. |
| `TRUST_PROXY` | `1` quando estiver atrás de proxy. |
| `TZ_OPERACAO` | Fuso que define "hoje" e a hora dos resumos (padrão `America/Fortaleza`). |
| `EVOLUTION_GO_URL` / `EVOLUTION_GO_TOKEN` | Opcional. Instância da Evolution Go que manda os avisos. Só vale se nada estiver conectado em Ajustes. |
| `UAZAPI_URL` / `UAZAPI_TOKEN` | Opcional. O mesmo, pela UAZAPI (usada se a Evolution Go do .env estiver vazia). |
| `NICO_DATA_DIR` | Pasta do banco (padrão `./data`). |

Copie `.env.example` para `.env` e preencha. As chaves ficam só no servidor.

### Docker

```powershell
docker build -t nico-task .
```

```powershell
docker run -d --name nico-task -p 4190:4190 -v nico-task-dados:/app/data --env-file .env nico-task
```

### Backup

Tudo está em `data/nico-task.sqlite` (mais os arquivos `-wal`/`-shm` enquanto roda). Copie a pasta `data` com o servidor parado, ou use `sqlite3 data/nico-task.sqlite ".backup backup.sqlite"`. Guarde também `data/.secret.key`: sem ela o token do WhatsApp salvo em Ajustes não abre e precisa ser digitado de novo.

## Esqueci a senha

- **Gestor**: o CEO redefine em **Equipe → Senha**.
- **CEO**: no servidor, rode o comando abaixo. Ele gera uma senha provisória e mostra uma vez.

```powershell
npm run redefinir-senha -- ceo@suaempresa.com.br
```

## Conectar o WhatsApp

Como CEO, abra **Ajustes → WhatsApp**, escolha o provedor e preencha:

- **Evolution Go**: endereço do servidor (o mesmo do Manager, sem `/manager`) e o **token da instância**. Não use a `GLOBAL_API_KEY`: ela é de administração.
- **UAZAPI**: endereço do servidor e token da instância.
- **Evolution API (v2)**: endereço, API key e nome da instância.

Ao salvar, o Nico Task confere se a instância está conectada e mostra o número. Depois use **Enviar teste para o meu WhatsApp** (precisa do seu telefone em Meu perfil). O token fica cifrado no banco (chave em `data/.secret.key`, que entra no backup junto com o banco) e nunca volta para o navegador.

## WhatsApp com IA (n8n)

1. Como CEO, em **Ajustes → Integração n8n**, gere um token (aparece uma vez só).
2. Importe `n8n/nico-task-whatsapp.json` no n8n e siga o `n8n/LEIA-ME.md` (credenciais, webhook da instância — Evolution Go, UAZAPI ou Evolution API —, checklist de teste).
3. Cadastre o WhatsApp de cada pessoa em **Equipe**: é pelo número que o agente sabe quem está falando. Número fora da equipe não recebe resposta.

Exemplos do que dá para mandar: "cria tarefa pra Ana ligar pro fornecedor amanhã", "minhas tarefas de hoje", "#12 não consegui falar, ligo de tarde", "#12 feito".

## Testes

```powershell
npm test
```

```powershell
npm run typecheck
```

## Diferenças em relação ao prompt original

O prompt pedia TanStack Start + Supabase + Tailwind/shadcn. Por decisão, o projeto usa a base do **ZapFlow OS** (Vite + React + Express + SQLite, login próprio, mesmo visual), que roda em qualquer PC, VPS ou Docker sem serviço externo. Por isso:

- Login por e-mail e senha, sem Google. Senha com no mínimo 8 caracteres, letra e número.
- Sem "esqueci a senha" por e-mail: o CEO redefine (veja acima).
- Anexos ficaram para uma próxima versão.
- Entrou o que o prompt não tinha: papéis CEO/gestor, responsável por tarefa, registro de tentativas de contato e integração com WhatsApp.

## Créditos

Arquitetura e sistema visual baseados no **ZapFlow OS** (licença MIT, © 2026 Matheus Mongarde). O texto da licença está em `docs/LICENCA-ZAPFLOW.txt`.

## Licença

MIT — veja `LICENSE`. Use, copie e adapte à vontade; mantenha os avisos de licença (deste projeto e do ZapFlow OS).

## Segurança

Nada de dado real vai para o repositório: `data/` (banco e `data/.secret.key`) e `.env` ficam fora pelo `.gitignore`. O fluxo do n8n não traz chave nenhuma — as credenciais são criadas no seu n8n. Achou uma falha? Abra uma issue sem detalhes sensíveis e peça um contato privado.
