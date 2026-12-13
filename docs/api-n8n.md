# API v1 do to-do · Task.ia (para o n8n)

Base: `{URL do to-do}/api/v1` — ex.: `https://tarefas.suaempresa.com.br/api/v1`

## Autenticação

Cabeçalho `Authorization: Bearer nt_...`. O token é criado pelo Diretor em **Ajustes → Integração n8n**
e aparece uma vez só. No n8n, guarde numa credencial **Header Auth** (Name: `Authorization`,
Value: `Bearer nt_...`). Nunca cole o token direto num nó.

## Quem está falando

Toda chamada leva `telefone` (de quem mandou a mensagem no WhatsApp): em query string nos `GET`
e no corpo JSON nos `POST`/`PATCH`. Aceita qualquer formato (`5585988887777`,
`558588887777@s.whatsapp.net`, `(85) 98888-7777`); com ou sem o 9 é a mesma pessoa.
A ação é feita **em nome dessa pessoa**, com as mesmas regras do painel:

- Diretor vê e mexe em tudo, e passa tarefa para qualquer um.
- Gestor vê e mexe só nas tarefas dele (ou que ele criou) e só cria tarefa para si.
- Número fora da equipe: `403` com `{ "cadastrado": false }`.

Erros sempre vêm como `{ "error": "mensagem em português" }` (a IA pode repetir a mensagem).
Nome ambíguo de responsável: `409` com `{ "error": "...", "candidatos": [{ "id", "nome" }] }`.

## Rotas

### `GET /contexto?telefone=...`
Chame **antes** da IA, para montar o prompt. Nunca dá 403: número desconhecido volta
`{ "cadastrado": false, "hoje", "dia_semana", "hora" }`.

```json
{
  "cadastrado": true,
  "hoje": "2026-12-10", "dia_semana": "quinta-feira", "hora": "14:32",
  "whatsapp_avisos": true,
  "pessoa": { "id": "...", "nome": "Ana Souza", "papel": "Gestor" },
  "equipe": [{ "id": "...", "nome": "Nico", "papel": "Diretor" }, { "id": "...", "nome": "Ana Souza", "papel": "Gestor" }],
  "resumo": { "minhas_abertas": 4, "minhas_atrasadas": 1, "minhas_hoje": 2, "equipe_abertas": 12, "equipe_atrasadas": 3 }
}
```
(`equipe_*` só aparece para o Diretor.)

### `GET /tarefas?telefone=...&filtro=...&responsavel=...`
- `filtro`: `abertas` (padrão), `hoje` (prazo hoje ou antes + foco do dia), `atrasadas`, `semana`
  (prazo até 7 dias), `caixa` (caixa de entrada), `concluidas_hoje`, `todas`.
- `responsavel` (opcional): nome, pedaço do nome, telefone ou id.

```json
{
  "total": 2, "filtro": "abertas",
  "tarefas": [{
    "codigo": "#12", "id": "uuid", "titulo": "Ligar para o fornecedor",
    "status": "A fazer", "prioridade": "Alta", "prazo": "10/12", "prazo_iso": "2026-12-10",
    "atrasada": false, "responsavel": "Ana Souza", "criada_por": "Nico",
    "tentativas": 1, "ultima_tentativa": "não resolveu", "checklist": "1/3"
  }],
  "texto": "#12 Ligar para o fornecedor — Ana Souza · prazo 10/12 · A fazer"
}
```
`texto` é a lista já formatada, pronta para a IA mandar.

### `GET /tarefas/{ref}?telefone=...`
`ref` = código (`12` ou `#12`, na URL use `12`) ou id. Volta `tarefa` (com `notas`), `checklist` e
os últimos 10 registros de `andamento`.

### `POST /tarefas`
```json
{ "telefone": "...", "titulo": "Conferir caixa da loja 2", "notas": "opcional",
  "responsavel": "bruno", "prazo": "amanhã", "prioridade": "alta" }
```
- `responsavel` opcional (padrão: quem pediu). Só o Diretor passa para outra pessoa.
- `prazo`: `AAAA-MM-DD`, `DD/MM`, `DD/MM/AAAA`, `hoje`, `amanhã`, `depois de amanhã`.
- `prioridade`: `baixa`, `media`, `alta`, `urgente`.
- Tarefa para outra pessoa entra na **Caixa de entrada** dela e ela recebe aviso no WhatsApp.

Resposta `201`: `{ "ok": true, "tarefa": {...}, "mensagem": "Tarefa #13 criada para Bruno Lima, prazo 11/12." }`

### `PATCH /tarefas/{ref}`
Corpo com `telefone` e qualquer um de: `titulo`, `notas`, `prazo` (`null` ou `"sem prazo"` tira),
`prioridade`, `responsavel` (só Diretor).

### `POST /tarefas/{ref}/status`
`{ "telefone": "...", "status": "concluida" }` — aceita `caixa`, `a_fazer`, `em_andamento`,
`concluida` (e sinônimos: `feito`, `feita`, `fazendo`, `pendente`, `reaberta`).

### `POST /tarefas/{ref}/andamento`
Registra o que aconteceu. É o "resolveu?".
```json
{ "telefone": "...", "tipo": "tentativa", "resultado": "nao_resolveu", "texto": "O gerente não estava, volto amanhã" }
{ "telefone": "...", "tipo": "comentario", "texto": "Orçamento chega sexta" }
```
`resultado`: `resolveu` (registra e **conclui** a tarefa) ou `nao_resolveu` (registra; a tarefa continua aberta). Os nomes antigos `conseguiu` e `nao_conseguiu` ainda funcionam e só registram, sem concluir.

### `POST /whatsapp/enviar`
Responde quem escreveu, pelo WhatsApp conectado no to-do (Evolution Go, UAZAPI ou Evolution API). O número precisa ser de alguém da equipe; outro número recebe 403.
```json
{ "telefone": "5585988887777@s.whatsapp.net", "texto": "Anotei: #12 concluída.", "atraso_ms": 2000 }
```
`atraso_ms` (opcional, até 5000) mostra "digitando…" antes de mandar. Sem WhatsApp conectado: 503.

### `POST /whatsapp/midia`
Baixa o áudio, imagem ou PDF que a pessoa mandou e devolve `{ "base64Data": "...", "mimetype": "audio/ogg; codecs=opus" }`.
```json
{ "telefone": "...", "tipo": "audio", "id": "3EB0A1...", "mensagem": { "audioMessage": { ... } } }
```
- **Evolution Go**: precisa de `mensagem` (o `data.Message` do webhook; só as chaves `audioMessage`, `imageMessage` e `documentMessage` são usadas).
- **UAZAPI** e **Evolution API**: basta o `id` da mensagem.

## Avisos que o próprio to-do manda

Com o WhatsApp conectado em **Ajustes → WhatsApp** (ou pelo `.env`), o servidor manda sozinho:

- tarefa nova/passada para alguém → aviso para o responsável;
- gestor concluiu tarefa do Diretor → aviso para o Diretor;
- (opcional) gestor marcou "não resolveu" → aviso para o Diretor;
- resumo da manhã (cada pessoa, com atrasadas e de hoje) e resumo do fim do dia (Diretor).

Horários e chaves ficam em **Ajustes**. O n8n não precisa cuidar disso: ele só atende as respostas.
