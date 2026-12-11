// Conexão do WhatsApp (Evolution Go, UAZAPI, Evolution API) contra um servidor falso local.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.TZ_OPERACAO = 'America/Fortaleza';
delete process.env.NICO_WHATSAPP_FALSO;
delete process.env.UAZAPI_URL;
delete process.env.UAZAPI_TOKEN;
delete process.env.EVOLUTION_GO_URL;
delete process.env.EVOLUTION_GO_TOKEN;

const { criarApp } = await import('../server/index.mjs');
const { lerAjuste } = await import('../server/db.mjs');
const conexao = await import('../server/conexao-whatsapp.mjs');
const { enviarTexto, whatsappConfigurado } = await import('../server/whatsapp.mjs');

const TOKEN_CERTO = 'tok-teste-evogo-a1b2c3d4';
const recebidos = [];
let sendTextResponde404 = false;
let fake;
let FAKE;
let app;
let BASE;

before(async () => {
  // Evolution Go de mentira: /instance/status e /send/text (e a rota antiga /message/sendText)
  fake = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (c) => (corpo += c));
    req.on('end', () => {
      const responder = (status, json) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (req.headers.apikey !== TOKEN_CERTO) return responder(401, { error: 'unauthorized' });
      if (req.method === 'GET' && req.url === '/instance/status') {
        return responder(200, { data: { connected: true, loggedIn: true, myJid: '5585999990000:12@s.whatsapp.net', name: 'Loja Centro' } });
      }
      if (req.method === 'POST' && req.url === '/message/downloadmedia') {
        const pedido = JSON.parse(corpo || '{}');
        recebidos.push({ rota: req.url, corpo: pedido });
        if (!pedido.message?.audioMessage) return responder(500, { error: 'invalid media type' });
        return responder(200, { message: 'success', data: { base64: 'data:audio/ogg; codecs=opus;base64,T2dnUwAC', timestamp: '' } });
      }
      if (req.method === 'POST' && (req.url === '/send/text' || req.url === '/message/sendText')) {
        if (req.url === '/send/text' && sendTextResponde404) return responder(404, { error: 'not found' });
        recebidos.push({ rota: req.url, apikey: req.headers.apikey, corpo: JSON.parse(corpo || '{}') });
        return responder(200, { message: 'success', data: { Info: { ID: 'X1' } } });
      }
      responder(404, { error: 'not found' });
    });
  });
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  FAKE = `http://127.0.0.1:${fake.address().port}`;
  await new Promise((ok) => {
    app = criarApp().listen(0, '127.0.0.1', ok);
  });
  BASE = `http://127.0.0.1:${app.address().port}`;
});
after(() => {
  fake?.close();
  app?.close();
});

test('valida o que vem da tela', () => {
  assert.throws(() => conexao.salvarConexao({ provedor: 'zapi', url: FAKE, token: 'x' }), /provedor/i);
  assert.throws(() => conexao.salvarConexao({ provedor: 'evolution_go', url: '', token: 'x' }), /endereço/i);
  assert.throws(() => conexao.salvarConexao({ provedor: 'evolution_go', url: 'ftp://x.com', token: 'x' }), /http/i);
  assert.throws(() => conexao.salvarConexao({ provedor: 'evolution_go', url: 'https://user:pw@x.com', token: 'x' }), /usuário e senha/i);
  assert.throws(() => conexao.salvarConexao({ provedor: 'evolution_go', url: FAKE }), /token/i);
  assert.throws(() => conexao.salvarConexao({ provedor: 'evolution', url: FAKE, token: 'x' }), /instância/i);
  assert.equal(conexao.validarUrl('evogo.empresa.com.br/manager/'), 'https://evogo.empresa.com.br');
  assert.equal(conexao.validarUrl('http://10.0.0.5:4000/'), 'http://10.0.0.5:4000');
  assert.equal(whatsappConfigurado(), false, 'sem nada salvo e sem .env, avisos desligados');
});

test('salva a Evolution Go com o token cifrado e nunca devolve o token', async () => {
  const pub = conexao.salvarConexao({ provedor: 'evolution_go', url: `${FAKE}/manager`, token: TOKEN_CERTO });
  assert.equal(pub.url, FAKE, 'tira o /manager do fim');
  assert.equal(pub.provedorNome, 'Evolution Go');
  assert.equal(pub.tokenMascarado, `••••${TOKEN_CERTO.slice(-4)}`);
  assert.ok(!JSON.stringify(pub).includes(TOKEN_CERTO), 'token não sai na resposta');
  const cru = lerAjuste('whatsapp_conexao', null);
  assert.match(cru.token, /^enc:v1:/);
  assert.ok(!JSON.stringify(cru).includes(TOKEN_CERTO), 'token não fica em claro no banco');
  assert.equal(whatsappConfigurado(), true);
});

test('verifica a instância e lê o número conectado', async () => {
  const v = await conexao.verificarConexao();
  assert.equal(v.conectado, true);
  assert.equal(v.numero, '5585999990000');
  assert.equal(v.nome, 'Loja Centro');
  assert.equal(conexao.conexaoPublica().verificacao.conectado, true);
});

test('envia texto por /send/text com apikey e cai para /message/sendText se der 404', async () => {
  recebidos.length = 0;
  const r = await enviarTexto('5585988887777', 'Olá do teste');
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(recebidos[0], { rota: '/send/text', apikey: TOKEN_CERTO, corpo: { number: '5585988887777', text: 'Olá do teste' } });

  sendTextResponde404 = true;
  const r2 = await enviarTexto('5585988887777', 'Rota antiga');
  sendTextResponde404 = false;
  assert.deepEqual(r2, { ok: true });
  assert.equal(recebidos[1].rota, '/message/sendText');
});

test('token em branco mantém o salvo; trocar de provedor exige token novo', () => {
  conexao.salvarConexao({ provedor: 'evolution_go', url: FAKE, token: '' });
  assert.equal(conexao.conexaoAtual().token, TOKEN_CERTO);
  assert.throws(() => conexao.salvarConexao({ provedor: 'uazapi', url: FAKE, token: '' }), /token/i);
  assert.throws(() => conexao.salvarConexao({ provedor: 'evolution_go', url: FAKE, token: 'com espaço' }), /sem espaços/i);
});

test('token errado vira mensagem clara, sem derrubar nada', async () => {
  conexao.salvarConexao({ provedor: 'evolution_go', url: FAKE, token: 'tok-errado-0000' });
  const v = await conexao.verificarConexao();
  assert.equal(v.conectado, false);
  assert.match(v.mensagem, /recusou o token/);
  assert.deepEqual(await enviarTexto('5585988887777', 'x'), { ok: false, motivo: 'http_401' });
  const fora = await conexao.verificarConexao({ provedor: 'evolution_go', url: 'http://127.0.0.1:1', token: 'x', instancia: '' });
  assert.match(fora.mensagem, /Não consegui acessar/);
});

test('monta os pedidos de UAZAPI e Evolution API (v2) e lê o status de cada um', () => {
  const [u] = conexao.montarEnvio({ provedor: 'uazapi', url: 'https://x.uazapi.com', token: 't1' }, '558599', 'oi');
  assert.equal(u.url, 'https://x.uazapi.com/send/text');
  assert.equal(u.headers.token, 't1');
  const [e] = conexao.montarEnvio({ provedor: 'evolution', url: 'https://evo.x', token: 'k', instancia: 'Loja 1' }, '558599', 'oi');
  assert.equal(e.url, 'https://evo.x/message/sendText/Loja%201');
  assert.equal(e.headers.apikey, 'k');
  assert.equal(conexao.lerStatus('evolution', { instance: { instanceName: 'Loja 1', state: 'open' } }).conectado, true);
  assert.equal(conexao.lerStatus('uazapi', { instance: { status: 'connected', owner: '5585999990000' } }).numero, '5585999990000');
  assert.equal(conexao.lerStatus('evolution_go', { data: { connected: true, loggedIn: false } }).conectado, false);
});

test('rotas de Ajustes: só o Diretor mexe e o token nunca aparece', async () => {
  let cookie = '';
  const pedir = async (metodo, rota, corpo) => {
    const r = await fetch(BASE + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const texto = await r.text();
    return { status: r.status, texto, json: texto ? JSON.parse(texto) : null };
  };
  let r = await pedir('POST', '/api/primeira-conta', { name: 'Diretor Teste', email: 'ceo@conexao.test', password: 'senha123', phone: '85999990000' });
  assert.equal(r.status, 201);

  r = await pedir('PUT', '/api/ajustes/whatsapp', { provedor: 'evolution_go', url: FAKE, token: TOKEN_CERTO });
  assert.equal(r.status, 200);
  assert.equal(r.json.whatsapp.verificacao.conectado, true);
  assert.ok(!r.texto.includes(TOKEN_CERTO));

  r = await pedir('GET', '/api/ajustes');
  assert.equal(r.json.whatsapp.provedor, 'evolution_go');
  assert.ok(!r.texto.includes(TOKEN_CERTO), 'GET /ajustes não vaza o token');

  recebidos.length = 0;
  r = await pedir('POST', '/api/ajustes/whatsapp/teste');
  assert.equal(r.status, 200);
  assert.equal(recebidos[0].corpo.number, '5585999990000');

  r = await pedir('DELETE', '/api/ajustes/whatsapp');
  assert.equal(r.json.whatsapp.configurado, false);
  r = await pedir('POST', '/api/ajustes/whatsapp/teste');
  assert.equal(r.status, 400);
});

test('API v1 do n8n: responde e baixa mídia pela conexão do to-do', async () => {
  let cookie = '';
  const painel = async (metodo, rota, corpo) => {
    const r = await fetch(BASE + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  let r = await painel('POST', '/api/entrar', { email: 'ceo@conexao.test', password: 'senha123' });
  assert.equal(r.status, 200);
  r = await painel('POST', '/api/tokens', { name: 'n8n' });
  const token = r.json.token;
  const v1 = async (rota, corpo) => {
    const resp = await fetch(`${BASE}/api/v1${rota}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(corpo),
    });
    return { status: resp.status, json: await resp.json() };
  };

  // Cliente pelo nome e status "aguardando cliente" pelo WhatsApp
  r = await v1('/tarefas', { telefone: '5585999990000', titulo: 'Fotos do cardápio', cliente: 'Mahalo' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.tarefa.cliente, 'Mahalo');
  r = await v1(`/tarefas/${r.json.tarefa.codigo.slice(1)}/status`, { telefone: '5585999990000', status: 'aguardando cliente' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.tarefa.status, 'Aguardando cliente');

  r = await v1('/whatsapp/enviar', { telefone: '5585999990000@s.whatsapp.net', texto: 'oi' });
  assert.equal(r.status, 503, 'sem conexão: avisa');

  conexao.salvarConexao({ provedor: 'evolution_go', url: FAKE, token: TOKEN_CERTO });
  recebidos.length = 0;
  r = await v1('/whatsapp/enviar', { telefone: '5585999990000:7@s.whatsapp.net', texto: 'Feito, anotei.', atraso_ms: 2000 });
  assert.equal(r.status, 200);
  assert.deepEqual(recebidos[0].corpo, { number: '5585999990000', text: 'Feito, anotei.', delay: 2000 });

  r = await v1('/whatsapp/enviar', { telefone: '5511911112222@s.whatsapp.net', texto: 'oi' });
  assert.equal(r.status, 403, 'número fora da equipe não recebe nada');

  recebidos.length = 0;
  r = await v1('/whatsapp/midia', {
    telefone: '5585999990000@s.whatsapp.net',
    tipo: 'audio',
    id: '3EB0A1',
    mensagem: { audioMessage: { URL: 'https://mmg.whatsapp.net/x', mediaKey: 'AAA=' }, base64: 'x'.repeat(5000), conversation: 'ignora' },
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { base64Data: 'T2dnUwAC', mimetype: 'audio/ogg; codecs=opus' });
  assert.deepEqual(Object.keys(recebidos[0].corpo.message), ['audioMessage'], 'só a parte da mídia vai para a Evolution Go');

  r = await v1('/whatsapp/midia', { telefone: '5585999990000', tipo: 'imagem', id: 'X', mensagem: { imageMessage: {} } });
  assert.equal(r.status, 502);
  assert.match(r.json.error, /Evolution Go não entregou a mídia/);
});

test('download: UAZAPI e Evolution API pedem pelo id; respostas viram base64 puro', () => {
  const u = conexao.montarDownload({ provedor: 'uazapi', url: 'https://x.uazapi.com', token: 't' }, { id: 'M1', tipo: 'audio' });
  assert.equal(u.url, 'https://x.uazapi.com/message/download');
  assert.equal(JSON.parse(u.corpo).generate_mp3, true);
  const e = conexao.montarDownload({ provedor: 'evolution', url: 'https://evo.x', token: 'k', instancia: 'Loja' }, { id: 'M2' });
  assert.equal(e.url, 'https://evo.x/chat/getBase64FromMediaMessage/Loja');
  assert.deepEqual(JSON.parse(e.corpo).message, { key: { id: 'M2' } });
  assert.throws(() => conexao.montarDownload({ provedor: 'evolution_go', url: 'https://g', token: 't' }, { id: 'x' }), /objeto da mensagem/);
  assert.deepEqual(conexao.lerDownload({ base64Data: 'AAA', mimetype: 'audio/mpeg' }), { base64Data: 'AAA', mimetype: 'audio/mpeg' });
  assert.deepEqual(conexao.lerDownload({ base64: 'data:image/png;base64,BBB' }), { base64Data: 'BBB', mimetype: 'image/png' });
});
