// Cobrança semanal no grupo, reuniões de alinhamento e Google Agenda (com o Google simulado).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.NICO_WHATSAPP_FALSO = '1';
process.env.TZ_OPERACAO = 'America/Fortaleza';
process.env.GOOGLE_CLIENT_ID = 'cliente-teste.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'segredo-teste';
process.env.APP_URL = 'http://localhost:5176';

// ─── Google falso: intercepta só os endereços do Google, o resto vai para o servidor de teste
const fetchReal = globalThis.fetch;
const chamadasGoogle = [];
let proximoEvento = 1;
globalThis.fetch = async (url, opcoes = {}) => {
  const u = String(url);
  if (!/googleapis\.com|accounts\.google\.com/.test(u)) return fetchReal(url, opcoes);
  const metodo = opcoes.method || 'GET';
  const corpo = opcoes.body instanceof URLSearchParams ? Object.fromEntries(opcoes.body) : opcoes.body ? JSON.parse(opcoes.body) : null;
  chamadasGoogle.push({ metodo, url: u, corpo });
  const resp = (status, json) => new Response(status === 204 ? null : JSON.stringify(json), { status });
  if (u.startsWith('https://oauth2.googleapis.com/token')) {
    const idToken = `x.${Buffer.from(JSON.stringify({ email: 'ana@gmail.test' })).toString('base64url')}.y`;
    return resp(200, { access_token: 'acesso-1', expires_in: 3600, refresh_token: 'refresh-1', id_token: idToken });
  }
  if (u.startsWith('https://oauth2.googleapis.com/revoke')) return resp(200, {});
  if (u.includes('/calendar/v3/')) {
    if (metodo === 'POST') return resp(200, { id: `ev${proximoEvento++}` });
    if (metodo === 'PATCH') return resp(200, { id: u.split('/').pop() });
    if (metodo === 'DELETE') return resp(204);
  }
  return resp(404, {});
};

const { criarApp } = await import('../server/index.mjs');
const { ligarAvisos, enviadasEmTeste, filaVazia, normalizarGrupo } = await import('../server/whatsapp.mjs');
const { ligarGoogle, filaGoogleVazia, eventoDaTarefa } = await import('../server/google.mjs');
const { hoje, somarDias } = await import('../server/datas.mjs');

let servidor;
let BASE;
before(async () => {
  ligarAvisos();
  ligarGoogle();
  await new Promise((ok) => {
    servidor = criarApp().listen(0, '127.0.0.1', ok);
  });
  BASE = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor?.close());

function cliente() {
  let cookie = '';
  return async (metodo, rota, corpo) => {
    const r = await fetchReal(BASE + rota, {
      method: metodo,
      redirect: 'manual',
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
    return { status: r.status, json, location: r.headers.get('location') };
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

test('ID do grupo: aceita número ou @g.us e recusa link de convite', () => {
  assert.equal(normalizarGrupo('120363012345678901'), '120363012345678901@g.us');
  assert.equal(normalizarGrupo(' 120363012345678901@g.us '), '120363012345678901@g.us');
  assert.equal(normalizarGrupo(''), '');
  assert.throws(() => normalizarGrupo('https://chat.whatsapp.com/AbCdEf'), /convite/);
  assert.throws(() => normalizarGrupo('grupo da loja'), /inválido/);
});

test('cobrança semanal vai para o grupo com atrasadas e as da semana', async () => {
  let r = await diretor('POST', '/api/tarefas', { title: 'Mandar relatório de vendas', assignee_id: ids.ana, due_date: somarDias(hoje(), -2) });
  assert.equal(r.status, 201);
  r = await diretor('POST', '/api/tarefas', { title: 'Visitar a loja do centro', assignee_id: ids.ana, due_date: somarDias(hoje(), 3) });
  assert.equal(r.status, 201);

  r = await diretor('PATCH', '/api/ajustes/lembretes', { semanal_ativo: true });
  assert.equal(r.status, 400, 'sem grupo não liga');
  r = await ana('PATCH', '/api/ajustes/lembretes', { grupo: '120363012345678901' });
  assert.equal(r.status, 403, 'gestor não mexe');
  r = await diretor('PATCH', '/api/ajustes/lembretes', { grupo: '120363012345678901', semanal_ativo: true, semanal_dia: 1, semanal_hora: '08:30' });
  assert.equal(r.status, 200);
  assert.equal(r.json.lembretes.grupo, '120363012345678901@g.us');
  assert.equal(r.json.lembretes.semanal_hora, '08:30');

  await filaVazia();
  enviadasEmTeste.length = 0;
  r = await diretor('POST', '/api/ajustes/whatsapp/grupo/enviar', {});
  assert.equal(r.status, 200);
  const msg = enviadasEmTeste.find((m) => m.numero === '120363012345678901@g.us');
  assert.ok(msg, 'mensagem foi para o grupo');
  assert.match(msg.texto, /Cobrança da semana/);
  assert.match(msg.texto, /\*Ana Souza\*/);
  assert.match(msg.texto, /🔴 #\d+ Mandar relatório de vendas/);
  assert.match(msg.texto, /📅 #\d+ Visitar a loja do centro/);

  r = await diretor('GET', '/api/ajustes/lembretes/previa');
  assert.match(r.json.semanal, /Cobrança da semana/);
});

test('reuniões: só o Diretor registra e vê o histórico', async () => {
  let r = await ana('POST', '/api/reunioes', { notes: 'x' });
  assert.equal(r.status, 403);
  r = await diretor('POST', '/api/reunioes', { held_on: hoje(), notes: 'Ana fecha o relatório até sexta.' });
  assert.equal(r.status, 201);
  assert.equal(r.json.reunioes.length, 1);
  assert.equal(r.json.reunioes[0].held_on, hoje());
  assert.equal(r.json.reunioes[0].created_by_name, 'Dora Diretora');
  r = await diretor('POST', '/api/reunioes', { held_on: '2026-02-30' });
  assert.equal(r.status, 400);
  const id = (await diretor('GET', '/api/reunioes')).json.reunioes[0].id;
  r = await diretor('DELETE', `/api/reunioes/${id}`);
  assert.equal(r.json.reunioes.length, 0);
});

test('Google Agenda: conectar, e a demanda vira evento que acompanha a tarefa', async () => {
  let r = await ana('GET', '/api/google');
  assert.equal(r.json.google.configurado, true);
  assert.equal(r.json.google.conectado, false);
  assert.equal(r.json.google.urlDeRetorno, 'http://localhost:5176/api/google/callback');

  r = await ana('GET', '/api/google/conectar');
  assert.equal(r.status, 302);
  const autorizacao = new URL(r.location);
  assert.equal(autorizacao.host, 'accounts.google.com');
  assert.match(autorizacao.searchParams.get('scope'), /calendar\.events/);
  const state = autorizacao.searchParams.get('state');

  r = await cliente()('GET', `/api/google/callback?code=abc&state=outro`);
  assert.equal(r.location, '/perfil?google=erro', 'state desconhecido é recusado');
  r = await cliente()('GET', `/api/google/callback?code=abc&state=${state}`);
  assert.equal(r.location, '/perfil?google=ok');

  r = await ana('GET', '/api/google');
  assert.equal(r.json.google.conectado, true);
  assert.equal(r.json.google.email, 'ana@gmail.test');
  r = await diretor('GET', '/api/pessoas');
  assert.equal(r.json.pessoas.find((p) => p.id === ids.ana).google, true, 'Diretor vê quem conectou');

  // Sincronizar manda as que já existiam (as duas da cobrança)
  chamadasGoogle.length = 0;
  r = await ana('POST', '/api/google/sincronizar', {});
  assert.equal(r.json.enviados, 2);

  // Demanda nova com prazo → evento de dia inteiro
  chamadasGoogle.length = 0;
  r = await diretor('POST', '/api/tarefas', { title: 'Treinar equipe nova', assignee_id: ids.ana, due_date: somarDias(hoje(), 5) });
  const tarefa = r.json.tarefa;
  await filaGoogleVazia();
  const criado = chamadasGoogle.find((c) => c.metodo === 'POST' && c.url.includes('/calendar/v3/'));
  assert.ok(criado, 'evento criado');
  assert.equal(criado.corpo.summary, `#${tarefa.seq} Treinar equipe nova`);
  assert.equal(criado.corpo.start.date, somarDias(hoje(), 5));
  assert.equal(criado.corpo.end.date, somarDias(hoje(), 6));

  // Prazo muda → atualiza o mesmo evento
  chamadasGoogle.length = 0;
  await diretor('PATCH', `/api/tarefas/${tarefa.id}`, { due_date: somarDias(hoje(), 6) });
  await filaGoogleVazia();
  assert.ok(chamadasGoogle.some((c) => c.metodo === 'PATCH' && c.corpo.start.date === somarDias(hoje(), 6)));

  // Concluída → ✔ no título
  chamadasGoogle.length = 0;
  await ana('PATCH', `/api/tarefas/${tarefa.id}`, { status: 'done' });
  await filaGoogleVazia();
  assert.ok(chamadasGoogle.some((c) => c.metodo === 'PATCH' && c.corpo.summary.startsWith('✔ ')));

  // Mudar só a posição não chama o Google
  chamadasGoogle.length = 0;
  await diretor('PATCH', `/api/tarefas/${tarefa.id}`, { position: 99 });
  await filaGoogleVazia();
  assert.equal(chamadasGoogle.length, 0);

  // Excluída → evento apagado
  await diretor('DELETE', `/api/tarefas/${tarefa.id}`);
  await filaGoogleVazia();
  assert.ok(chamadasGoogle.some((c) => c.metodo === 'DELETE'));

  // Desconectar revoga e some do estado
  r = await ana('DELETE', '/api/google');
  assert.equal(r.json.google.conectado, false);
  assert.ok(chamadasGoogle.some((c) => c.url.includes('/revoke')));
});

test('evento da tarefa: descrição com prioridade e código', () => {
  const ev = eventoDaTarefa({ id: 't1', seq: 7, title: 'Ligar', notes: 'Falar com o João', priority: 'high', status: 'todo', due_date: '2026-12-31' });
  assert.equal(ev.end.date, '2027-01-01');
  assert.match(ev.description, /Prioridade: Alta/);
  assert.match(ev.description, /Código: #7/);
});

test('foto de perfil: cada um troca a sua, todos veem, e só imagem de verdade entra', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
  const dataUrl = (b, tipo = 'image/jpeg') => `data:${tipo};base64,${b.toString('base64')}`;

  // Sem foto: a lista traz foto null e o endereço dá 404
  let r = await diretor('GET', '/api/pessoas');
  assert.equal(r.json.pessoas.find((p) => p.id === ids.ana).foto, null);
  assert.equal((await diretor('GET', `/api/pessoas/${ids.ana}/foto`)).status, 404);

  // Recusa o que não é imagem, mesmo dizendo que é
  r = await ana('PUT', '/api/eu/foto', { imagem: dataUrl(Buffer.from('<script>alert(1)</script>')) });
  assert.equal(r.status, 400);
  r = await ana('PUT', '/api/eu/foto', { imagem: 'https://exemplo.com/foto.jpg' });
  assert.equal(r.status, 400);
  r = await ana('PUT', '/api/eu/foto', { imagem: dataUrl(Buffer.concat([jpeg, Buffer.alloc(141 * 1024)])) });
  assert.equal(r.status, 413);

  // Aceita JPEG, e o Diretor vê a foto da Ana
  r = await ana('PUT', '/api/eu/foto', { imagem: dataUrl(jpeg) });
  assert.equal(r.status, 200);
  const versao = r.json.pessoas.find((p) => p.id === ids.ana).foto;
  assert.ok(versao);
  r = await diretor('GET', `/api/pessoas/${ids.ana}/foto?v=${versao}`);
  assert.equal(r.status, 200);

  // Sem login não vê
  assert.equal((await cliente()('GET', `/api/pessoas/${ids.ana}/foto`)).status, 401);

  // Remove
  r = await ana('DELETE', '/api/eu/foto');
  assert.equal(r.json.pessoas.find((p) => p.id === ids.ana).foto, null);
});

test('cargo Desenvolvedor: acesso de Diretor, com o nome Desenvolvedor na tela', async () => {
  let r = await diretor('POST', '/api/pessoas', { name: 'Dev Teste', email: 'dev@teste.com', role: 'ceo', cargo: 'desenvolvedor', password: 'senha1234' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const id = r.json.pessoa?.id ?? r.json.id;
  const ver = async () => (await diretor('GET', '/api/pessoas')).json.pessoas.find((p) => p.id === id);
  assert.equal((await ver()).role, 'ceo');
  assert.equal((await ver()).cargo, 'desenvolvedor');
  // Cargo que não existe é recusado
  assert.equal((await diretor('PATCH', `/api/pessoas/${id}`, { cargo: 'admin' })).status, 400);
  // Virar gestor limpa o cargo; voltar a Desenvolvedor grava de novo
  await diretor('PATCH', `/api/pessoas/${id}`, { role: 'gestor' });
  assert.equal((await ver()).cargo, null);
  await diretor('PATCH', `/api/pessoas/${id}`, { role: 'ceo', cargo: 'desenvolvedor' });
  assert.equal((await ver()).cargo, 'desenvolvedor');
  // Entra e tem acesso de Diretor (Equipe é só do Diretor)
  const dev = cliente();
  assert.equal((await dev('POST', '/api/entrar', { email: 'dev@teste.com', password: 'senha1234' })).status, 200);
  assert.equal((await dev('GET', '/api/pessoas')).status, 200);
  assert.equal((await dev('POST', '/api/pessoas', { name: 'X', email: 'x@teste.com', password: 'senha1234' })).status, 201);
});

test('Aguardando cliente: fica aberta, mas sai da cobrança de atraso', async () => {
  const { textoResumoManha, textoCobrancaSemanal } = await import('../server/whatsapp.mjs');
  const ontem = somarDias(hoje(), -1);
  let r = await diretor('POST', '/api/tarefas', { title: 'Esperando fotos do cliente', assignee_id: ids.ana, due_date: ontem, status: 'todo' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const id = r.json.tarefa.id;
  const ana = { id: ids.ana };
  assert.match(textoResumoManha(ana) || '', /Esperando fotos do cliente/);
  r = await diretor('PATCH', `/api/tarefas/${id}`, { status: 'waiting' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.tarefa.status, 'waiting');
  // Sumiu do resumo da manhã e da cobrança semanal, mas continua na lista de abertas
  assert.doesNotMatch(textoResumoManha(ana) || '', /Esperando fotos do cliente/);
  assert.doesNotMatch(textoCobrancaSemanal() || '', /Esperando fotos do cliente/);
  const lista = (await diretor('GET', '/api/tarefas')).json.tarefas;
  assert.ok(lista.some((t) => t.id === id && t.status === 'waiting'));
  // Status que não existe continua recusado
  assert.equal((await diretor('PATCH', `/api/tarefas/${id}`, { status: 'parada' })).status, 400);
});

test('cliente / loja: cria pelo nome, liga na tarefa, e só o Diretor renomeia', async () => {
  let r = await ana('POST', '/api/clientes', { name: '  Mahalo ' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const mahalo = r.json.cliente;
  assert.equal(mahalo.name, 'Mahalo');
  // Mesmo nome com outra caixa: é o mesmo cliente
  r = await diretor('POST', '/api/clientes', { name: 'MAHALO' });
  assert.equal(r.json.cliente.id, mahalo.id);
  assert.equal((await diretor('POST', '/api/clientes', { name: '   ' })).status, 400);

  r = await ana('POST', '/api/tarefas', { title: 'Cardápio novo', client_id: mahalo.id });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.tarefa.client_id, mahalo.id);
  assert.equal(r.json.tarefa.client_name, 'Mahalo');
  const id = r.json.tarefa.id;
  assert.equal((await ana('PATCH', `/api/tarefas/${id}`, { client_id: 'nao-existe' })).status, 400);

  // Gestor não renomeia; Diretor sim, e a tarefa acompanha
  assert.equal((await ana('PATCH', `/api/clientes/${mahalo.id}`, { name: 'Outro' })).status, 403);
  r = await diretor('PATCH', `/api/clientes/${mahalo.id}`, { name: 'Mahalo Burger' });
  assert.equal(r.status, 200);
  const t = (await ana('GET', '/api/tarefas')).json.tarefas.find((x) => x.id === id);
  assert.equal(t.client_name, 'Mahalo Burger');
  // Tirar o cliente
  r = await ana('PATCH', `/api/tarefas/${id}`, { client_id: null });
  assert.equal(r.json.tarefa.client_id, null);
  assert.ok((await ana('GET', '/api/clientes')).json.clientes.some((c) => c.name === 'Mahalo Burger'));
});

test('cliente: nome de filtro ("Todos os clientes", "sem cliente") não vira cadastro, e o que já entrou é limpo', async () => {
  for (const nome of ['Todos os clientes', 'todos', 'Sem cliente', 'TODAS AS LOJAS']) {
    const r = await diretor('POST', '/api/clientes', { name: nome });
    assert.equal(r.status, 400, nome);
  }
  const loja = (await diretor('POST', '/api/clientes', { name: 'Loja Norte' })).json.cliente;
  assert.equal((await diretor('PATCH', `/api/clientes/${loja.id}`, { name: 'Todos os clientes' })).status, 400);

  // Um "Todos os clientes" que entrou antes da trava: a limpeza desativa e solta as demandas
  const { db } = await import('../server/db.mjs');
  const { limparClientesReservados } = await import('../server/clientes.mjs');
  db.prepare("INSERT INTO clients (id, name, active, created_at) VALUES ('cli-ruim', 'Todos os clientes', 1, '2026-01-01T00:00:00Z')").run();
  const t = (await diretor('POST', '/api/tarefas', { title: 'Ligar para o contador', client_id: 'cli-ruim' })).json.tarefa;
  assert.equal(t.client_id, 'cli-ruim');
  assert.equal(limparClientesReservados(), 1);
  assert.equal(limparClientesReservados(), 0);
  const depois = (await diretor('GET', '/api/tarefas')).json.tarefas.find((x) => x.id === t.id);
  assert.equal(depois.client_id, null);
  const ruim = (await diretor('GET', '/api/clientes')).json.clientes.find((c) => c.id === 'cli-ruim');
  assert.equal(ruim.active, false);
});
