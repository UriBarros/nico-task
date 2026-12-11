// Fluxo do n8n: estrutura do JSON e o leitor de webhook (global_var) com os três provedores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const fluxo = JSON.parse(fs.readFileSync(new URL('../n8n/nico-task-whatsapp.json', import.meta.url), 'utf8'));
const no = (nome) => fluxo.nodes.find((n) => n.name === nome);

/** Roda o código do nó global_var como o n8n roda: com $input.first().json.body. */
function lerWebhook(body) {
  const rodar = new Function('$input', no('global_var').parameters.jsCode);
  const [item] = rodar({ first: () => ({ json: { body } }) });
  return item.json;
}

test('estrutura: ligações apontam para nós que existem e nada de segredo no arquivo', () => {
  const nomes = new Set(fluxo.nodes.map((n) => n.name));
  assert.equal(nomes.size, fluxo.nodes.length, 'nomes de nó repetidos');
  for (const [origem, saidas] of Object.entries(fluxo.connections)) {
    assert.ok(nomes.has(origem), `ligação sai de nó inexistente: ${origem}`);
    for (const lista of Object.values(saidas)) for (const ramo of lista) for (const l of ramo || []) assert.ok(nomes.has(l.node), `ligação para nó inexistente: ${l.node}`);
  }
  const texto = JSON.stringify(fluxo);
  assert.ok(!/sk-[A-Za-z0-9_-]{10,}/.test(texto), 'chave OpenAI no arquivo');
  assert.ok(!/sk-ant-[A-Za-z0-9_-]{10,}/.test(texto), 'chave Anthropic no arquivo');
  assert.ok(!/nt_[A-Za-z0-9_-]{10,}/.test(texto), 'token do Nico no arquivo');
  assert.ok(!/openai_apikey/i.test(texto));
  assert.ok(!/Bearer [A-Za-z0-9]/.test(texto), 'Bearer com valor escrito');
  assert.equal(fluxo.active, false);
});

test('respostas e mídia vão pelo to-do, com a credencial do Nico', () => {
  for (const nome of ['enviarTexto', 'avisarErro', 'baixarPdf', 'baixarImagem', 'contexto']) {
    const n = no(nome);
    assert.match(n.parameters.url, /nico_url.*\/api\/v1\//, nome);
    assert.equal(n.credentials?.httpHeaderAuth?.name, 'to-do Task.ia API', nome);
    assert.ok(!/uazapi|apikey|token/i.test(JSON.stringify(n.parameters)), `${nome} não fala direto com o provedor`);
  }
  assert.match(no('enviarTexto').parameters.url, /\/whatsapp\/enviar$/);
  assert.match(no('baixarImagem').parameters.url, /\/whatsapp\/midia$/);
  assert.ok(JSON.stringify(no('deveResponder?').parameters).includes('provedor'));
});

test('Evolution Go: texto, LID, aparelho no JID, mídia sem base64', () => {
  let r = lerWebhook({
    event: 'Message',
    instanceToken: 'qualquer',
    instanceName: 'loja',
    data: {
      Info: { Chat: '5585988887777@s.whatsapp.net', Sender: '5585988887777:12@s.whatsapp.net', SenderAlt: '99887766@lid', IsFromMe: false, IsGroup: false, ID: '3EB0A1', PushName: 'Ana' },
      Message: { conversation: '#12 feito' },
    },
  });
  assert.equal(r.provedor, 'evolution_go');
  assert.equal(r.telefone, '5585988887777@s.whatsapp.net');
  assert.equal(r.telefone_limpo, '5585988887777');
  assert.equal(r.tipo, 'texto');
  assert.equal(r.mensagem, '#12 feito');
  assert.equal(r.messageid, '3EB0A1');
  assert.equal(r.pushname, 'Ana');
  assert.equal(r.fromMe, false);
  assert.equal(r.isGroup, false);
  assert.equal(r.midia, null);

  // Remetente só como @lid, telefone no SenderAlt
  r = lerWebhook({ event: 'Message', data: { Info: { Chat: '99887766@lid', Sender: '99887766@lid', SenderAlt: '5585988887777@s.whatsapp.net', ID: 'X' }, Message: { extendedTextMessage: { text: 'oi', contextInfo: { quotedMessage: { conversation: '📌 Nova tarefa #12' } } } } } });
  assert.equal(r.telefone, '5585988887777@s.whatsapp.net');
  assert.equal(r.mensagem, 'oi');
  assert.equal(r.citada, '📌 Nova tarefa #12');

  r = lerWebhook({
    event: 'Message',
    data: {
      Info: { Chat: '5585988887777@s.whatsapp.net', Sender: '5585988887777@s.whatsapp.net', ID: 'A1' },
      Message: { audioMessage: { URL: 'https://mmg.whatsapp.net/x', mimetype: 'audio/ogg; codecs=opus', mediaKey: 'AAA=', directPath: '/v/x' }, base64: 'T2dnUw'.repeat(1000) },
    },
  });
  assert.equal(r.tipo, 'audio');
  assert.deepEqual(Object.keys(r.midia), ['audioMessage']);
  assert.ok(!JSON.stringify(r.midia).includes('T2dnUw'), 'base64 do webhook não vai para o Nico');

  r = lerWebhook({ event: 'Message', data: { Info: { Chat: 'x@s.whatsapp.net', Sender: '5585988887777@s.whatsapp.net', ID: 'D1' }, Message: { documentMessage: { mimetype: 'application/pdf', fileName: 'boleto.pdf', caption: 'segue' } } } });
  assert.equal(r.tipo, 'documento');
  assert.equal(r.nomeArquivo, 'boleto.pdf');
  assert.equal(r.mensagem, 'segue');

  r = lerWebhook({ event: 'Message', data: { Info: { Chat: '5585988887777@s.whatsapp.net', Sender: '5585988887777@s.whatsapp.net', ID: 'I1' }, Message: { imageMessage: { mimetype: 'image/jpeg', caption: 'nota', JPEGThumbnail: 'abc' } } } });
  assert.equal(r.tipo, 'imagem');
  assert.equal(r.midia.imageMessage.JPEGThumbnail, undefined);

  r = lerWebhook({ event: 'Message', data: { Info: { Chat: '120363000000@g.us', Sender: '5585988887777@s.whatsapp.net', IsGroup: true, ID: 'G1' }, Message: { conversation: 'oi grupo' } } });
  assert.equal(r.isGroup, true);

  r = lerWebhook({ event: 'Message', data: { Info: { Chat: '5585988887777@s.whatsapp.net', Sender: '5585999990000@s.whatsapp.net', IsFromMe: true, ID: 'M1' }, Message: { conversation: 'resposta do Nico' } } });
  assert.equal(r.fromMe, true);
});

test('Evolution API (v2) e UAZAPI continuam sendo lidas', () => {
  let r = lerWebhook({
    event: 'messages.upsert',
    instance: 'loja',
    data: { key: { remoteJid: '5585988887777@s.whatsapp.net', fromMe: false, id: 'E1' }, pushName: 'Ana', message: { conversation: 'minhas tarefas' }, messageType: 'conversation' },
  });
  assert.equal(r.provedor, 'evolution');
  assert.equal(r.telefone, '5585988887777@s.whatsapp.net');
  assert.equal(r.mensagem, 'minhas tarefas');
  assert.equal(r.tipo, 'texto');

  r = lerWebhook({
    token: 'qualquer',
    BaseUrl: 'https://x.uazapi.com',
    chat: { wa_chatid: '5585988887777@s.whatsapp.net' },
    message: { chatid: '5585988887777@s.whatsapp.net', sender: '5585988887777@s.whatsapp.net', senderName: 'Ana', messageType: 'Conversation', text: '#12 não consegui falar', messageid: 'U1', fromMe: false },
  });
  assert.equal(r.provedor, 'uazapi');
  assert.equal(r.telefone_limpo, '5585988887777');
  assert.equal(r.tipo, 'texto');
  assert.equal(r.messageid, 'U1');
  assert.ok(!('apikey-uazapi' in r), 'o token da UAZAPI não circula mais no fluxo');

  r = lerWebhook({ message: { chatid: '5585988887777@s.whatsapp.net', sender: '5585988887777@s.whatsapp.net', messageType: 'AudioMessage', messageid: 'U2' } });
  assert.equal(r.tipo, 'audio');

  r = lerWebhook({ event: 'Connected', data: {} });
  assert.equal(r.provedor, '');
  assert.equal(r.tipo, '');
});

test('IA: Claude no agente e na imagem, sem OpenAI e sem parâmetros que o Claude recusa', () => {
  const texto = JSON.stringify(fluxo);
  assert.ok(!/openAi|lmChatOpenAi/.test(texto), 'sobrou nó da OpenAI');
  const chat = no('Claude (Anthropic)');
  assert.equal(chat.type, '@n8n/n8n-nodes-langchain.lmChatAnthropic');
  assert.equal(chat.parameters.model.value, 'claude-opus-5');
  for (const campo of ['temperature', 'topK', 'topP', 'thinking', 'thinkingBudget']) assert.ok(!(campo in chat.parameters.options), campo);
  assert.deepEqual(fluxo.connections['Claude (Anthropic)'].ai_languageModel[0][0].node, 'Agente Nico');
  const img = no('analisarImagem');
  assert.equal(img.type, '@n8n/n8n-nodes-langchain.anthropic');
  assert.equal(img.parameters.modelId.value, 'claude-opus-5-5');
  assert.equal(img.credentials.anthropicApi.name, 'Anthropic');
  // áudio vai direto ao getMessage, que pede para escrever
  assert.equal(fluxo.connections.routerMessageType.main[1][0].node, 'getMessage');
  const rodar = (tipo, d) => new Function('$', '$input', no('getMessage').parameters.jsCode)(
    () => ({ first: () => ({ json: { tipo, mensagem: '' } }) }),
    { first: () => ({ json: d }) },
  )[0].json.mensagem;
  assert.match(rodar('audio', {}), /escrever/);
  assert.match(rodar('imagem', { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Uma nota fiscal' }] }), /Uma nota fiscal/);
});
