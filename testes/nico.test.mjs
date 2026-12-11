// Nico dentro do to-do: o agente (com um Claude falso), o chat do site, o webhook do WhatsApp
// e os ajustes. Nada sai para a Anthropic nem para o WhatsApp.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.NICO_WHATSAPP_FALSO = '1';
process.env.NICO_ESPERA_MS = '30';
process.env.TZ_OPERACAO = 'America/Fortaleza';
delete process.env.ANTHROPIC_API_KEY;

const { criarApp } = await import('../server/index.mjs');
const { enviadasEmTeste, filaVazia } = await import('../server/whatsapp.mjs');
const { usarClienteDeTeste, FERRAMENTAS, MODELO_NICO } = await import('../server/nico.mjs');
const { lerWebhook, dividirResposta, nicoOcioso, usarDownloadDeTeste } = await import('../server/nico-whatsapp.mjs');

// ─── Claude falso: cada pedido chama `roteiro`, que devolve a resposta ───────
const pedidos = [];
let roteiro = () => resposta('end_turn', [{ type: 'text', text: 'Oi!' }]);
const resposta = (stop_reason, content) => ({ id: 'msg_x', type: 'message', role: 'assistant', model: MODELO_NICO, stop_reason, content });
const usarTool = (id, name, input) => ({ type: 'tool_use', id, name, input });
const ultimoResultado = (p) => p.messages.at(-1).content.find((b) => b.type === 'tool_result');
usarClienteDeTeste({
  beta: {
    messages: {
      create: async (p) => {
        pedidos.push(structuredClone(p));
        return roteiro(p, pedidos.length);
      },
    },
  },
});

let servidor;
let BASE;
before(async () => {
  await new Promise((ok) => {
    servidor = criarApp().listen(0, '127.0.0.1', ok);
  });
  BASE = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor?.close());

function cliente() {
  let cookie = '';
  return async (metodo, rota, corpo) => {
    const r = await fetch(BASE + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let json = null;
    try {
      json = await r.json();
    } catch {
      json = null;
    }
    return { status: r.status, json };
  };
}

const diretor = cliente();
const ana = cliente();
const ids = {};

test('preparar equipe', async () => {
  let r = await diretor('POST', '/api/primeira-conta', { name: 'Dora Diretora', email: 'dora@todo.test', password: 'senha123', phone: '85999990000' });
  assert.equal(r.status, 201);
  r = await diretor('POST', '/api/pessoas', { name: 'Ana Souza', email: 'ana@todo.test', password: 'senha123', phone: '85988887777' });
  ids.ana = r.json.pessoa.id;
  assert.equal((await ana('POST', '/api/entrar', { email: 'ana@todo.test', password: 'senha123' })).status, 200);
});

test('ferramentas: nomes, esquemas e nada de tool_choice forçado', () => {
  assert.deepEqual(
    FERRAMENTAS.map((f) => f.name),
    ['listar_tarefas', 'ver_tarefa', 'criar_tarefa', 'atualizar_tarefa', 'mudar_status', 'registrar_andamento'],
  );
  for (const f of FERRAMENTAS) assert.equal(f.input_schema.type, 'object', f.name);
});

test('chat do site: Diretor cria tarefa para a Ana pelo Nico', async () => {
  pedidos.length = 0;
  roteiro = (p, n) => {
    if (n === 1) return resposta('tool_use', [{ type: 'thinking', thinking: '', signature: 'sig' }, usarTool('t1', 'criar_tarefa', { titulo: 'Ligar para o fornecedor', responsavel: 'Ana', prazo: 'amanhã' })]);
    const res = JSON.parse(ultimoResultado(p).content);
    return resposta('end_turn', [{ type: 'text', text: `Pronto ✅ ${res.mensagem}` }]);
  };
  const r = await diretor('POST', '/api/nico', { mensagem: 'cria pra Ana ligar para o fornecedor amanhã' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.mudou, true);
  assert.match(r.json.mensagens[1].texto, /Tarefa #\d+ criada para Ana Souza/);

  // Pedido para a Anthropic: modelo, esforço, fallback, cache nas instruções fixas, contexto separado
  const p = pedidos[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.deepEqual(p.output_config, { effort: 'medium' });
  assert.equal(p.fallbacks, 'default');
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(p.thinking, undefined);
  assert.equal(p.temperature, undefined);
  assert.equal(p.tool_choice, undefined);
  assert.deepEqual(p.system[0].cache_control, { type: 'ephemeral' });
  assert.equal(p.system[1].cache_control, undefined);
  assert.match(p.system[1].text, /Dora Diretora/);
  assert.match(p.system[1].text, /Papel: Diretor/);
  assert.match(p.system[1].text, /Canal: chat do site/);
  assert.match(p.system[0].text, /Você é o \*Ray\*/);

  // Segunda volta: o raciocínio volta inteiro e os resultados vêm numa mensagem só
  const p2 = pedidos[1];
  assert.equal(p2.messages.at(-2).role, 'assistant');
  assert.equal(p2.messages.at(-2).content[0].type, 'thinking');
  assert.equal(p2.messages.at(-1).content[0].tool_use_id, 't1');
  assert.equal(p2.messages.at(-1).content[0].is_error, undefined);

  const tarefas = (await ana('GET', '/api/tarefas')).json.tarefas;
  const t = tarefas.find((x) => x.title === 'Ligar para o fornecedor');
  assert.ok(t, 'tarefa criada');
  assert.equal(t.assignee_id, ids.ana);
  assert.equal(t.status, 'inbox');
  assert.equal(t.source, 'painel');
  ids.tarefa = t.seq;
});

test('chat do site: gestor não passa tarefa para outra pessoa (erro volta para o Nico explicar)', async () => {
  pedidos.length = 0;
  roteiro = (p, n) => {
    if (n === 1) return resposta('tool_use', [usarTool('t9', 'criar_tarefa', { titulo: 'Fazer algo', responsavel: 'Dora' })]);
    return resposta('end_turn', [{ type: 'text', text: 'Só o Diretor pode passar tarefa para outra pessoa.' }]);
  };
  const r = await ana('POST', '/api/nico', { mensagem: 'cria pra Dora fazer algo' });
  assert.equal(r.status, 200);
  assert.equal(r.json.mudou, false);
  const res = ultimoResultado(pedidos[1]);
  assert.equal(res.is_error, true);
  assert.match(JSON.parse(res.content).error, /.+/);
  assert.match(pedidos[0].system[1].text, /Papel: Gestor/);
});

test('conversa guardada: só texto, relida na próxima mensagem, e apagável', async () => {
  pedidos.length = 0;
  roteiro = () => resposta('end_turn', [{ type: 'text', text: 'Tudo certo.' }]);
  await diretor('POST', '/api/nico', { mensagem: 'obrigado' });
  const msgs = pedidos[0].messages;
  assert.equal(msgs[0].role, 'user');
  assert.equal(msgs[0].content, 'cria pra Ana ligar para o fornecedor amanhã');
  assert.equal(typeof msgs[1].content, 'string', 'resposta antiga vai só como texto, sem raciocínio');
  assert.equal(msgs.at(-1).content[0].text, 'obrigado');

  let r = await diretor('GET', '/api/nico');
  assert.equal(r.json.mensagens.length, 4);
  assert.equal(r.json.nico.configurado, true);
  // A conversa da Ana é só dela
  r = await ana('GET', '/api/nico');
  assert.ok(r.json.mensagens.every((m) => !/fornecedor/.test(m.texto)));

  assert.equal((await diretor('DELETE', '/api/nico')).status, 200);
  assert.equal((await diretor('GET', '/api/nico')).json.mensagens.length, 0);
});

test('recusa e troca de modelo no meio da resposta', async () => {
  roteiro = () => resposta('refusal', []);
  let r = await diretor('POST', '/api/nico', { mensagem: 'x' });
  assert.equal(r.status, 200);
  assert.match(r.json.mensagens[1].texto, /Não consigo ajudar/);

  // Depois do bloco "fallback", o raciocínio de antes não volta
  pedidos.length = 0;
  roteiro = (p, n) => {
    if (n === 1)
      return resposta('tool_use', [
        { type: 'thinking', thinking: '', signature: 'a' },
        { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-5' } },
        { type: 'thinking', thinking: '', signature: 'b' },
        usarTool('t2', 'listar_tarefas', { filtro: 'abertas' }),
      ]);
    return resposta('end_turn', [{ type: 'text', text: 'Aqui estão.' }]);
  };
  r = await diretor('POST', '/api/nico', { mensagem: 'o que está aberto?' });
  assert.equal(r.status, 200);
  const devolvido = pedidos[1].messages.at(-2).content.map((b) => b.type);
  assert.deepEqual(devolvido, ['fallback', 'thinking', 'tool_use']);
});

test('sem mensagem, e sem chave da Anthropic, o site explica', async () => {
  assert.equal((await diretor('POST', '/api/nico', { mensagem: '  ' })).status, 400);
  usarClienteDeTeste(null);
  const r = await diretor('POST', '/api/nico', { mensagem: 'oi' });
  assert.equal(r.status, 503);
  assert.match(r.json.error, /chave da Anthropic/);
  assert.equal((await diretor('GET', '/api/nico')).json.nico.configurado, false);
  usarClienteDeTeste({ beta: { messages: { create: async (p) => (pedidos.push(structuredClone(p)), roteiro(p, pedidos.length)) } } });
});

test('ajustes: chave da Anthropic cifrada, nunca volta inteira; só o Diretor', async () => {
  const chave = 'sk-ant-api03-' + 'a'.repeat(40) + 'WXYZ';
  assert.equal((await ana('PUT', '/api/ajustes/nico', { chave })).status, 403);
  assert.equal((await diretor('PUT', '/api/ajustes/nico', { chave: 'errada' })).status, 400);
  let r = await diretor('PUT', '/api/ajustes/nico', { chave });
  assert.equal(r.status, 200);
  assert.equal(r.json.nico.configurado, true);
  assert.equal(r.json.nico.origem, 'painel');
  assert.ok(!JSON.stringify(r.json).includes(chave));
  assert.match(r.json.nico.chaveMascarada, /WXYZ$/);
  r = await diretor('GET', '/api/ajustes');
  assert.ok(!JSON.stringify(r.json).includes(chave));
  assert.match(r.json.nico.webhook, /^\/api\/webhook\/whatsapp\/[A-Za-z0-9_-]{20,}$/);
  ids.webhook = r.json.nico.webhook;
  r = await diretor('DELETE', '/api/ajustes/nico');
  assert.equal(r.json.nico.origem, null);
});

// ─── WhatsApp ────────────────────────────────────────────────────────────────
const evoGo = (texto, id, de = '5585988887777', extra = {}) => ({
  event: 'Message',
  data: { Info: { Chat: `${de}@s.whatsapp.net`, Sender: `${de}@s.whatsapp.net`, IsFromMe: false, IsGroup: false, ID: id, PushName: 'Ana', ...extra }, Message: { conversation: texto } },
});
const postarWebhook = (rota, body) =>
  fetch(BASE + rota, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({
    status: r.status,
    json: await r.json(),
  }));

test('leitor do webhook: os três provedores', () => {
  let r = lerWebhook(evoGo('#12 feito', 'A1'));
  assert.equal(r.provedor, 'evolution_go');
  assert.equal(r.telefone_limpo, '5585988887777');
  assert.equal(r.mensagem, '#12 feito');
  r = lerWebhook({ event: 'messages.upsert', data: { key: { remoteJid: '5585988887777@s.whatsapp.net', fromMe: false, id: 'E1' }, message: { conversation: 'oi' } } });
  assert.equal(r.provedor, 'evolution');
  r = lerWebhook({ message: { chatid: '5585988887777@s.whatsapp.net', sender: '5585988887777@s.whatsapp.net', messageType: 'Conversation', text: 'oi', messageid: 'U1', fromMe: false } });
  assert.equal(r.provedor, 'uazapi');
  assert.equal(lerWebhook({ event: 'Connected' }).provedor, '');
  assert.equal(lerWebhook(null).provedor, '');
});

test('resposta dividida em mensagens do WhatsApp', () => {
  assert.deepEqual(dividirResposta('## Oi\n**Ana**, tudo certo.\n\n*#12* Ligar\n\n\nFim'), ['Oi\n*Ana*, tudo certo.', '*#12* Ligar', 'Fim']);
});

test('webhook: endereço errado é 404, estranhos e grupos são ignorados', async () => {
  assert.equal((await postarWebhook('/api/webhook/whatsapp/errado', evoGo('oi', 'Z0'))).status, 404);
  let r = await postarWebhook(ids.webhook, evoGo('oi', 'Z1', '5511900000000'));
  assert.equal(r.json.resultado, 'fora_da_equipe');
  r = await postarWebhook(ids.webhook, evoGo('oi', 'Z2', '5585988887777', { IsGroup: true }));
  assert.equal(r.json.resultado, 'ignorada');
  r = await postarWebhook(ids.webhook, evoGo('oi', 'Z3', '5585988887777', { IsFromMe: true }));
  assert.equal(r.json.resultado, 'ignorada');
});

test('webhook: Ana manda duas mensagens seguidas, o Nico junta e conclui a tarefa', async () => {
  pedidos.length = 0;
  enviadasEmTeste.length = 0;
  roteiro = (p, n) => {
    if (n === 1) return resposta('tool_use', [usarTool('w1', 'mudar_status', { codigo: String(ids.tarefa), status: 'concluida' })]);
    return resposta('end_turn', [{ type: 'text', text: `Boa, Ana! ✅\n\n*#${ids.tarefa}* concluída.` }]);
  };
  assert.equal((await postarWebhook(ids.webhook, evoGo('liguei pro fornecedor', 'W1'))).json.resultado, 'recebida');
  assert.equal((await postarWebhook(ids.webhook, evoGo(`pode fechar a #${ids.tarefa}`, 'W2'))).json.resultado, 'recebida');
  assert.equal((await postarWebhook(ids.webhook, evoGo('repetida', 'W2'))).json.resultado, 'repetida');
  await nicoOcioso();
  await filaVazia();

  assert.equal(pedidos.length, 2, 'uma resposta só para as duas mensagens');
  assert.equal(pedidos[0].messages.at(-1).content.at(-1).text, `liguei pro fornecedor\npode fechar a #${ids.tarefa}`);
  assert.match(pedidos[0].system[1].text, /Canal: WhatsApp/);
  assert.deepEqual(
    enviadasEmTeste.map((m) => m.texto),
    ['Boa, Ana! ✅', `*#${ids.tarefa}* concluída.`],
  );
  assert.ok(enviadasEmTeste.every((m) => m.numero === '85988887777' || m.numero.endsWith('85988887777')));

  const t = (await ana('GET', '/api/tarefas')).json.tarefas.find((x) => x.seq === ids.tarefa);
  assert.equal(t.status, 'done');
  // Conversa do WhatsApp aparece no site também
  const conversa = (await ana('GET', '/api/nico')).json.mensagens;
  assert.equal(conversa.at(-1).canal, 'whatsapp');
});

test('webhook: imagem vai para o Claude; áudio pede para escrever', async () => {
  pedidos.length = 0;
  enviadasEmTeste.length = 0;
  usarDownloadDeTeste(async () => ({ base64Data: Buffer.from('imagem-falsa').toString('base64'), mimetype: 'image/jpeg' }));
  roteiro = () => resposta('end_turn', [{ type: 'text', text: 'Recebi.' }]);
  await postarWebhook(ids.webhook, {
    event: 'Message',
    data: { Info: { Chat: '5585988887777@s.whatsapp.net', Sender: '5585988887777@s.whatsapp.net', ID: 'IMG1' }, Message: { imageMessage: { mimetype: 'image/jpeg', caption: 'pedido do cliente' } } },
  });
  await postarWebhook(ids.webhook, {
    event: 'Message',
    data: { Info: { Chat: '5585988887777@s.whatsapp.net', Sender: '5585988887777@s.whatsapp.net', ID: 'AUD1' }, Message: { audioMessage: { mimetype: 'audio/ogg' } } },
  });
  await nicoOcioso();
  await filaVazia();
  usarDownloadDeTeste(null);
  const conteudo = pedidos[0].messages.at(-1).content;
  assert.equal(conteudo[0].type, 'image');
  assert.equal(conteudo[0].source.media_type, 'image/jpeg');
  assert.match(conteudo.at(-1).text, /Legenda: pedido do cliente/);
  assert.match(conteudo.at(-1).text, /áudio/);
  // O que fica guardado é só o texto (sem a imagem)
  const guardada = (await ana('GET', '/api/nico')).json.mensagens.at(-2);
  assert.ok(!guardada.texto.includes(conteudo[0].source.data));
  assert.deepEqual(enviadasEmTeste.map((m) => m.texto), ['Recebi.']);
});

test('webhook: novo endereço invalida o antigo', async () => {
  const r = await diretor('POST', '/api/ajustes/nico/novo-endereco');
  assert.notEqual(r.json.nico.webhook, ids.webhook);
  assert.equal((await postarWebhook(ids.webhook, evoGo('oi', 'N1'))).status, 404);
});
