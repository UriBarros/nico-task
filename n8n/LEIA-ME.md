# to-do · Task.ia no WhatsApp (n8n)

> **Opcional.** O assistente agora roda dentro do próprio to-do com o nome **Ray** (Ajustes → Ray) e atende o site e o WhatsApp sem n8n. Use este fluxo só se preferir o n8n, e nunca os dois no mesmo número (a pessoa receberia duas respostas).

O arquivo `nico-task-whatsapp.json` é o fluxo do **Agente Nico**. Ele recebe as mensagens da **Evolution Go**, da **UAZAPI** ou da **Evolution API (v2)** (reconhece sozinho qual é), descobre quem está falando, entende texto, áudio, imagem e PDF, e cria, lista e atualiza tarefas pela API v1 do to-do (`docs/api-n8n.md`).

Quem manda os avisos (tarefa nova, resumo da manhã, resumo do fim do dia) é o **próprio to-do**. O n8n só responde a quem escreve, e até a resposta e o download de áudio/imagem/PDF passam pelo to-do: o token do WhatsApp fica só lá, nunca no n8n.

## 1. Importar

1. No n8n: **Workflows → Import from File** → escolha `nico-task-whatsapp.json`.
2. Abra o nó **Config** e troque `nico_url` pelo endereço do seu to-do (ex.: `https://tarefas.suaempresa.com.br`, sem `/api/v1` e sem barra no final).

## 2. Credenciais

Nenhuma chave vem no arquivo. Crie ou escolha as credenciais abaixo e selecione em cada nó indicado.

| Credencial | Tipo no n8n | Como preencher | Nós |
|---|---|---|---|
| **to-do Task.ia API** | Header Auth | No to-do, como Diretor: **Ajustes → Integração n8n → gerar token** (ele aparece uma vez só). No n8n: Name = `Authorization`, Value = `Bearer ` + o token. | `contexto`, `listar_tarefas`, `ver_tarefa`, `criar_tarefa`, `atualizar_tarefa`, `mudar_status`, `registrar_andamento`, `baixarPdf`, `baixarImagem`, `enviarTexto`, `avisarErro` |
| **Anthropic** | Anthropic | Sua chave da API da Anthropic (console.anthropic.com → API Keys), cadastrada só na credencial. | `Claude (Anthropic)`, `analisarImagem` |
| **Redis** (no arquivo: "Redis NiA") | Redis | Seu Redis. | `pushRedis`, `getRedis`, `deleteRedis`, `Memória Redis` |

Não existe credencial de WhatsApp no n8n: a conexão (provedor, endereço e token) fica em **Ajustes → WhatsApp** do to-do.

## 3. Ligar o webhook da instância

Primeiro conecte a instância no to-do (**Ajustes → WhatsApp**) e use **Enviar teste** para ver que ela manda. Depois:

1. Salve e **ative** o workflow.
2. Abra o nó **Webhook** e copie a **Production URL**.
3. Cole essa URL no webhook **da mesma instância** conectada no to-do (é ela que manda as respostas):

**Evolution Go**
- No Manager, abra a instância e configure o webhook com essa URL, assinando o evento **MESSAGE** (`Message`). Pela API é o `POST /instance/connect` com `webhookUrl` e `subscribe: ["MESSAGE"]` (header `apikey` = token da instância).
- Não use o `WEBHOOK_URL` global do servidor se ele tiver outras instâncias: aí todas mandariam mensagens para este fluxo.
- Se o servidor estiver com `WEBHOOK_FILES=true` sem MinIO, a mídia vem em base64 dentro do webhook. O fluxo não usa esse base64 (o to-do baixa de novo), então pode deixar desligado para o webhook ficar leve.

**UAZAPI**
- No painel, cole a URL no webhook da instância, evento de **mensagens**. Se der, marque para não mandar as mensagens enviadas pela própria API.

**Evolution API (v2)**
- Webhook da instância com o evento `MESSAGES_UPSERT`.

O fluxo reconhece o formato sozinho. Mensagens que não são de conversa (status da conexão, presença etc.) são ignoradas.

## 4. Como funciona (resumo)

- Ignora mensagens enviadas por nós, grupos e tipos sem conteúdo (figurinha, reação).
- Chama `GET /api/v1/contexto`. Número fora da equipe (`cadastrado: false`) não recebe resposta.
- Imagem é descrita pelo Claude e PDF é lido; tudo vira texto. O Claude não ouve áudio: quando chega um, o Nico pede para a pessoa escrever.
- Modelos: o agente usa `claude-opus-5` e a imagem usa `claude-opus-5-5`. O nó de chat do n8n 2.7.5 sempre manda o raciocínio desligado, e o Claude Opus 5.5 e o Sonnet 5.5 recusam isso; por isso o agente fica no Opus 5. Para gastar menos, `claude-haiku-5-5` também funciona nesse nó.
- Mensagens seguidas em até 8 segundos são juntadas (buffer no Redis) e recebem uma resposta só.
- O agente usa as ferramentas da API. O **telefone** de quem fala vai sempre do webhook: a IA não escolhe o número. Diretor e gestor seguem as mesmas permissões do painel.
- A resposta é quebrada nas linhas em branco e enviada em mensagens curtas.

## 5. Checklist de teste

Antes, cadastre no to-do (Equipe) os celulares do Diretor e de pelo menos um gestor.

- [ ] Do celular de um **gestor**, mande `minhas tarefas` → vem a lista dele, com os códigos (`#12`).
- [ ] Do celular do **Diretor**, mande `cria tarefa pra Ana ligar pro fornecedor amanhã` → confirma "Tarefa #N criada para a Ana, prazo …", a tarefa aparece no painel na caixa de entrada da Ana, e a Ana recebe o aviso (se os avisos estiverem ligados em Ajustes).
- [ ] Do celular do **gestor**, mande `#12 não resolvi, o gerente não estava` → registra "não resolveu" na tarefa #12 com o motivo (veja o andamento no painel), e a tarefa continua aberta.
- [ ] Gestor: `#12 resolvi, levei nas lojas` → registra "resolveu" e a tarefa vai para Concluída.
- [ ] Gestor: `cria uma tarefa pro Bruno` → o Nico explica que só o Diretor passa tarefa para outra pessoa.
- [ ] Mande um **áudio** curto ("o que eu tenho pra hoje?") → responde como se fosse texto.
- [ ] Mande 3 mensagens seguidas rápidas → chega uma resposta só.
- [ ] De um número **fora da equipe**, mande "oi" → nenhuma resposta (a execução para no `cadastrado?`).
- [ ] Mande algo num **grupo** em que a instância está → nenhuma resposta.

## Problemas comuns

- **Nada acontece**: veja em *Executions* se o webhook chegou. Se não chegou, confira a URL de produção no webhook da instância e se o workflow está ativo. Se chegou e parou no `deveResponder?`, abra o `global_var`: `provedor` vazio quer dizer que o formato não foi reconhecido.
- **Recebe mas não responde (erro em `enviarTexto`)**: 503 = WhatsApp não conectado em Ajustes do to-do; 502 = o provedor recusou (confira a conexão em Ajustes → WhatsApp → Verificar conexão).
- **Imagem "não consegui ver"**: veja o `baixarImagem` e o `analisarImagem`. O webhook precisa vir da mesma instância conectada no to-do.
- **Para no nó `contexto` com erro 401**: token errado ou revogado. Gere outro em Ajustes e atualize a credencial "to-do Task.ia API" (o valor precisa começar com `Bearer `).
- **Para no `cadastrado?`**: o telefone que chegou não bate com nenhum da equipe. Confira o número cadastrado no to-do (com DDD).
- **Responde "Tive um probleminha"**: o agente falhou (normalmente a credencial Anthropic, ou falta de crédito na conta da Anthropic). Abra a execução e veja o nó `Agente Nico`.
