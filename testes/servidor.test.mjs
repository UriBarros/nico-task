// Testes de ponta a ponta do servidor: banco em memória, WhatsApp falso.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.NICO_WHATSAPP_FALSO = '1';
process.env.TZ_OPERACAO = 'America/Fortaleza';

const { criarApp } = await import('../server/index.mjs');
const { ligarAvisos, enviadasEmTeste, filaVazia, textoResumoManha } = await import('../server/whatsapp.mjs');
const { interpretarData, somarDias, hoje, inicioDoDia } = await import('../server/datas.mjs');
const { variantesTelefone } = await import('../server/comum.mjs');

let servidor;
let BASE;

before(async () => {
  ligarAvisos();
  await new Promise((ok) => {
    servidor = criarApp().listen(0, '127.0.0.1', ok);
  });
  BASE = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor?.close());

/** Cliente com cookie de sessão próprio (um por pessoa). */
function cliente() {
  let cookie = '';
  return async (metodo, rota, corpo, extraHeaders = {}) => {
    const r = await fetch(BASE + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...extraHeaders },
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

async function api(token, metodo, rota, corpo) {
  const r = await fetch(`${BASE}/api/v1${rota}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: r.status, json: await r.json() };
}

const ceo = cliente();
const ana = cliente();
const bruno = cliente();
const ids = {};
let token;

test('datas e telefones', () => {
  assert.equal(interpretarData('2026-02-30'), null);
  assert.equal(interpretarData('hoje'), hoje());
  assert.equal(interpretarData('amanhã'), somarDias(hoje(), 1));
  assert.match(interpretarData('10/12'), /^\d{4}-12-10$/);
  assert.equal(inicioDoDia('2026-12-10'), '2026-12-10T03:00:00.000Z'); // Fortaleza = UTC-3
  assert.deepEqual(variantesTelefone('(85) 98888-7777').sort(), ['5585988887777', '558588887777'].sort());
  assert.deepEqual(variantesTelefone('558588887777@s.whatsapp.net').sort(), ['5585988887777', '558588887777'].sort());
});

test('primeira conta vira Diretor e só existe uma vez', async () => {
  let r = await ceo('GET', '/api/estado');
  assert.equal(r.json.precisaPrimeiraConta, true);
  r = await ceo('POST', '/api/primeira-conta', { name: 'Nico Diretor', email: 'ceo@nico.test', password: 'senha123', phone: '85999990000' });
  assert.equal(r.status, 201);
  assert.equal(r.json.pessoa.role, 'ceo');
  r = await bruno('POST', '/api/primeira-conta', { name: 'Intruso', email: 'x@nico.test', password: 'senha123' });
  assert.equal(r.status, 409);
  r = await ceo('GET', '/api/tarefas');
  assert.equal(r.json.tarefas.length, 3, 'tarefas de boas-vindas');
});

test('login errado responde em português', async () => {
  const r = await cliente()('POST', '/api/entrar', { email: 'ceo@nico.test', password: 'errada123' });
  assert.equal(r.status, 401);
  assert.equal(r.json.error, 'E-mail ou senha incorretos.');
});

test('Diretor cadastra gestores; gestor não cadastra ninguém', async () => {
  let r = await ceo('POST', '/api/pessoas', { name: 'Ana Souza', email: 'ana@nico.test', password: 'senha123', phone: '85988887777' });
  assert.equal(r.status, 201);
  ids.ana = r.json.pessoa.id;
  r = await ceo('POST', '/api/pessoas', { name: 'Bruno Lima', email: 'bruno@nico.test', password: 'senha123', phone: '85977776666' });
  ids.bruno = r.json.pessoa.id;
  r = await ceo('POST', '/api/pessoas', { name: 'Dup', email: 'dup@nico.test', password: 'senha123', phone: '558588887777' });
  assert.equal(r.status, 409, 'mesmo telefone sem o 9 é a mesma pessoa');

  assert.equal((await ana('POST', '/api/entrar', { email: 'ANA@nico.test', password: 'senha123' })).status, 200);
  assert.equal((await bruno('POST', '/api/entrar', { email: 'bruno@nico.test', password: 'senha123' })).status, 200);
  r = await ana('POST', '/api/pessoas', { name: 'X', email: 'x2@nico.test', password: 'senha123' });
  assert.equal(r.status, 403);
});

test('visibilidade: gestor vê só o que é dele', async () => {
  enviadasEmTeste.length = 0;
  let r = await ceo('POST', '/api/tarefas', { title: 'Ligar para o fornecedor de embalagens', assignee_id: ids.ana, due_date: hoje() });
  assert.equal(r.status, 201);
  ids.tarefaAna = r.json.tarefa.id;
  assert.equal(r.json.tarefa.status, 'inbox');
  await filaVazia();
  assert.equal(enviadasEmTeste.length, 1, 'Ana recebe aviso no WhatsApp');
  assert.equal(enviadasEmTeste[0].numero, '5585988887777');
  assert.match(enviadasEmTeste[0].texto, /Nova tarefa/);

  r = await ana('GET', '/api/tarefas');
  assert.ok(r.json.tarefas.some((t) => t.id === ids.tarefaAna));
  assert.ok(!r.json.tarefas.some((t) => t.title.startsWith('Bem-vindo')), 'Ana não vê tarefas do Diretor');
  r = await bruno('GET', '/api/tarefas');
  assert.equal(r.json.tarefas.length, 0);
  r = await bruno('GET', `/api/tarefas/${ids.tarefaAna}/detalhes`);
  assert.equal(r.status, 404);
  r = await bruno('PATCH', `/api/tarefas/${ids.tarefaAna}`, { status: 'done' });
  assert.equal(r.status, 404);
});

test('gestor não passa tarefa para outro e não exclui tarefa do Diretor', async () => {
  let r = await ana('POST', '/api/tarefas', { title: 'Minha tarefa', assignee_id: ids.bruno });
  assert.equal(r.status, 403);
  r = await ana('PATCH', `/api/tarefas/${ids.tarefaAna}`, { assignee_id: ids.bruno });
  assert.equal(r.status, 403);
  r = await ana('DELETE', `/api/tarefas/${ids.tarefaAna}`);
  assert.equal(r.status, 403);
  r = await ana('POST', '/api/tarefas', { title: 'Organizar estoque' });
  assert.equal(r.status, 201);
  assert.equal(r.json.tarefa.assignee_id, ids.ana);
  r = await ana('DELETE', `/api/tarefas/${r.json.tarefa.id}`);
  assert.equal(r.status, 200);
});

test('andamento: tentativa, checklist, etiqueta e conclusão', async () => {
  let r = await ana('POST', `/api/tarefas/${ids.tarefaAna}/andamento`, { kind: 'attempt', outcome: 'fail', body: 'Não atendeu' });
  assert.equal(r.status, 201);
  assert.equal(r.json.tarefa.attempts, 1);
  assert.equal(r.json.tarefa.last_attempt, 'fail');
  r = await ana('POST', `/api/tarefas/${ids.tarefaAna}/checklist`, { title: 'Pedir orçamento' });
  assert.equal(r.json.checklist.length, 1);
  r = await ana('PATCH', `/api/checklist/${r.json.checklist[0].id}`, { is_done: true });
  assert.equal(r.json.checklist[0].is_done, true);
  r = await ana('POST', `/api/tarefas/${ids.tarefaAna}/etiquetas`, { name: 'Fornecedor' });
  assert.equal(r.json.tarefa.tags[0].name, 'Fornecedor');

  enviadasEmTeste.length = 0;
  r = await ana('PATCH', `/api/tarefas/${ids.tarefaAna}`, { status: 'done' });
  assert.ok(r.json.tarefa.completed_at);
  await filaVazia();
  assert.ok(enviadasEmTeste.some((m) => m.numero === '5585999990000' && /concluiu/.test(m.texto)), 'Diretor é avisado');

  r = await ceo('GET', `/api/tarefas/${ids.tarefaAna}/detalhes`);
  const tipos = r.json.andamento.map((e) => e.kind);
  assert.ok(tipos.includes('created') && tipos.includes('attempt') && tipos.includes('status'));
  r = await ana('PATCH', `/api/tarefas/${ids.tarefaAna}`, { status: 'todo' });
  assert.equal(r.json.tarefa.completed_at, null);
});

test('andamento: "resolveu" pelo painel conclui a tarefa; "não resolveu" deixa aberta', async () => {
  let r = await ana('POST', `/api/tarefas/${ids.tarefaAna}/andamento`, { kind: 'attempt', outcome: 'fail', body: 'Gerente não estava', concluir: true });
  assert.equal(r.status, 201);
  assert.equal(r.json.tarefa.status, 'todo', 'concluir só vale com resolveu');
  r = await ana('POST', `/api/tarefas/${ids.tarefaAna}/andamento`, { kind: 'attempt', outcome: 'ok', body: 'Levei nas três lojas', concluir: true });
  assert.equal(r.json.tarefa.status, 'done');
  assert.ok(r.json.tarefa.completed_at);
  assert.equal(r.json.tarefa.last_attempt, 'ok');
  const tipos = r.json.andamento.map((e) => e.kind);
  assert.ok(tipos.includes('status'), 'a conclusão entra no histórico');
  r = await ana('PATCH', `/api/tarefas/${ids.tarefaAna}`, { status: 'todo' });
  assert.equal(r.json.tarefa.completed_at, null);
});

test('trava de origem barra POST de outro site', async () => {
  const r = await ceo('POST', '/api/tarefas', { title: 'CSRF' }, { origin: 'https://site-malicioso.com' });
  assert.equal(r.status, 403);
});

test('API v1 (n8n): token, telefone e regras do gestor', async () => {
  assert.equal((await api(null, 'GET', '/contexto?telefone=85988887777')).status, 401);
  let r = await ana('POST', '/api/tokens', { name: 'n8n' });
  assert.equal(r.status, 403, 'só o Diretor cria token');
  r = await ceo('POST', '/api/tokens', { name: 'n8n' });
  token = r.json.token;
  assert.match(token, /^nt_/);

  r = await api(token, 'GET', '/contexto?telefone=558588887777');
  assert.equal(r.json.cadastrado, true);
  assert.equal(r.json.pessoa.nome, 'Ana Souza');
  r = await api(token, 'GET', '/contexto?telefone=5511912345678');
  assert.equal(r.json.cadastrado, false);
  r = await api(token, 'GET', '/tarefas?telefone=5511912345678');
  assert.equal(r.status, 403);

  enviadasEmTeste.length = 0;
  r = await api(token, 'POST', '/tarefas', { telefone: '85999990000', titulo: 'Conferir caixa da loja 2', responsavel: 'bruno', prazo: 'amanhã', prioridade: 'alta' });
  assert.equal(r.status, 201);
  assert.equal(r.json.tarefa.responsavel, 'Bruno Lima');
  assert.equal(r.json.tarefa.prioridade, 'Alta');
  const codigo = r.json.tarefa.codigo;
  await filaVazia();
  assert.ok(enviadasEmTeste.some((m) => m.numero === '5585977776666'));

  r = await api(token, 'POST', '/tarefas', { telefone: '85988887777', titulo: 'Tarefa para o Bruno', responsavel: 'Bruno' });
  assert.equal(r.status, 403, 'gestor não passa tarefa para outro pelo WhatsApp');

  r = await api(token, 'POST', `/tarefas/${encodeURIComponent(codigo)}/andamento`, { telefone: '85977776666', tipo: 'tentativa', resultado: 'não conseguiu', texto: 'Caixa fechado' });
  assert.equal(r.status, 201);
  assert.equal(r.json.tarefa.ultima_tentativa, 'não resolveu');
  // Nome antigo ("conseguiu") só registra; o novo ("resolveu") registra e conclui
  r = await api(token, 'POST', `/tarefas/${encodeURIComponent(codigo)}/andamento`, { telefone: '85977776666', tipo: 'tentativa', resultado: 'conseguiu', texto: 'Falei com o caixa' });
  assert.equal(r.json.tarefa.ultima_tentativa, 'resolveu');
  assert.notEqual(r.json.tarefa.status, 'Concluída');
  r = await api(token, 'POST', `/tarefas/${encodeURIComponent(codigo)}/andamento`, { telefone: '85977776666', tipo: 'tentativa', resultado: 'resolveu', texto: 'Caixa conferido' });
  assert.equal(r.json.tarefa.status, 'Concluída');
  r = await api(token, 'POST', `/tarefas/${codigo.slice(1)}/status`, { telefone: '85977776666', status: 'a_fazer' });
  assert.equal(r.json.tarefa.status, 'A fazer');

  r = await api(token, 'POST', `/tarefas/${encodeURIComponent(codigo)}/status`, { telefone: '85988887777', status: 'feito' });
  assert.equal(r.status, 404, 'Ana não vê a tarefa do Bruno');
  r = await api(token, 'POST', `/tarefas/${codigo.slice(1)}/status`, { telefone: '85977776666', status: 'feito' });
  assert.equal(r.json.tarefa.status, 'Concluída');

  r = await api(token, 'GET', '/tarefas?telefone=85999990000&filtro=todas&responsavel=bruno');
  assert.ok(r.json.texto.includes('Conferir caixa da loja 2'));
});

test('resumo da manhã lista atrasadas', async () => {
  await ceo('POST', '/api/tarefas', { title: 'Tarefa velha', assignee_id: ids.bruno, due_date: somarDias(hoje(), -3) });
  const texto = textoResumoManha({ id: ids.bruno, name: 'Bruno Lima' });
  assert.match(texto, /Atrasadas/);
  assert.match(texto, /Tarefa velha/);
});
