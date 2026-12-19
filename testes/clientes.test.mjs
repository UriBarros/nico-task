// Aba Clientes: quem vê o quê, gestores por cliente, ligação com o Nico e os números (API do Nico simulada).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.NICO_WHATSAPP_FALSO = '1';
process.env.TZ_OPERACAO = 'America/Fortaleza';
delete process.env.NICO_API_URL;
delete process.env.NICO_API_KEY;

const NICO = 'https://nico.exemplo.test';
const CHAVE_TESTE = `nico_${'t'.repeat(40)}abc`;
const fetchReal = globalThis.fetch;
const chamadas = [];
const falhar = { financeiro: false };

const RESTAURANTES = [
  { id: 'r1', nome: 'Pizzaria Alfa', lojas: [{ id: 'l1', nome: 'Alfa iFood', plataforma: 'ifood' }] },
  { id: 'r2', nome: 'Padaria Beta', lojas: [{ id: 'l2', nome: 'Beta 99', plataforma: '99food' }] },
];

globalThis.fetch = async (url, opcoes = {}) => {
  const u = new URL(String(url));
  if (u.origin !== NICO) return fetchReal(url, opcoes);
  const caminho = u.pathname.replace('/api/v1/', '');
  chamadas.push({ caminho, q: Object.fromEntries(u.searchParams) });
  const resp = (status, json) => new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  if (opcoes.headers?.Authorization !== `Bearer ${CHAVE_TESTE}`) {
    return resp(401, { erro: { codigo: 'nao_autorizado', mensagem: 'Chave inválida.' } });
  }
  const r = u.searchParams.get('restaurante');
  const periodo = { de: u.searchParams.get('de'), ate: u.searchParams.get('ate') };
  if (caminho === 'chave') return resp(200, { dados: { nome: 'to-do', conta: { nome: 'GTR' }, escopos: ['lojas', 'relatorios', 'financeiro'] } });
  if (caminho === 'restaurantes') return resp(200, { dados: RESTAURANTES, paginacao: { pagina: 1, limite: 500, total: 2, paginas: 1 } });
  if (caminho === 'relatorios/vendas') {
    const d = r === 'r1' ? { receita: 1000.5, pedidos: 20, ticketMedio: 50.03 } : { receita: 300, pedidos: 10, ticketMedio: 30 };
    return resp(200, { dados: d, periodo });
  }
  if (caminho === 'relatorios/cancelamentos') {
    const d = r === 'r1' ? { pedidos: 22, cancelados: 2, taxa: 0.0909, valorCancelado: 80 } : { pedidos: 10, cancelados: 0, taxa: 0, valorCancelado: 0 };
    return resp(200, { dados: d, periodo });
  }
  if (caminho === 'financeiro/resumo') {
    if (falhar.financeiro) return resp(403, { erro: { codigo: 'sem_escopo', mensagem: 'A chave não tem o escopo financeiro.' } });
    const d =
      r === 'r1'
        ? { liquido: 820.1, porRestaurante: [{ restaurante: 'Pizzaria Alfa', liquido: 820.1 }], proximoRepasse: { data: '2026-12-23', valor: 400, titulos: 3 }, lojasSemFinanceiro: [] }
        : { liquido: 0, porRestaurante: [], proximoRepasse: null, lojasSemFinanceiro: [{ id: 'l2', nome: 'Beta 99', restaurante: 'Padaria Beta' }] };
    return resp(200, { dados: d, periodo });
  }
  return resp(404, { erro: { codigo: 'nao_encontrado', mensagem: 'Consulta não encontrada.' } });
};

const { criarApp } = await import('../server/index.mjs');
const { periodoDe } = await import('../server/nico-plataforma.mjs');

let servidor;
let BASE;
before(async () => {
  await new Promise((ok) => {
    servidor = criarApp().listen(0, '127.0.0.1', ok);
  });
  BASE = `http://127.0.0.1:${servidor.address().port}`;
  await prepararEquipe();
});
after(() => servidor?.close());

function cliente() {
  let cookie = '';
  return async (metodo, rota, corpo) => {
    const r = await fetchReal(BASE + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const texto = await r.text();
    let json = null;
    try {
      json = JSON.parse(texto);
    } catch {
      json = null;
    }
    return { status: r.status, json, texto };
  };
}

const diretor = cliente();
const bia = cliente();
const caio = cliente();
const ids = {};

async function prepararEquipe() {
  let r = await diretor('POST', '/api/primeira-conta', { name: 'Dora Diretora', email: 'dora@todo.test', password: 'senha123' });
  assert.equal(r.status, 201);
  ids.dora = r.json.pessoa?.id ?? r.json.eu?.id;
  r = await diretor('POST', '/api/pessoas', { name: 'Bia Lima', email: 'bia@todo.test', password: 'senha123' });
  ids.bia = r.json.pessoa.id;
  r = await diretor('POST', '/api/pessoas', { name: 'Caio Reis', email: 'caio@todo.test', password: 'senha123' });
  ids.caio = r.json.pessoa.id;
  await bia('POST', '/api/entrar', { email: 'bia@todo.test', password: 'senha123' });
  await caio('POST', '/api/entrar', { email: 'caio@todo.test', password: 'senha123' });
  r = await diretor('POST', '/api/clientes', { name: 'Pizzaria Alfa' });
  ids.alfa = r.json.cliente.id;
  r = await diretor('POST', '/api/clientes', { name: 'Padaria Beta' });
  ids.beta = r.json.cliente.id;
  r = await diretor('POST', '/api/clientes', { name: 'Lanchonete Gama' });
  ids.gama = r.json.cliente.id;
}

test('períodos: mês atual, mês anterior (virando o ano) e últimos 7 dias', () => {
  assert.deepEqual(periodoDe('mes', '2026-12-18'), { chave: 'mes', de: '2026-12-01', ate: '2026-12-18' });
  assert.deepEqual(periodoDe('mes-anterior', '2026-12-18'), { chave: 'mes-anterior', de: '2026-11-01', ate: '2026-11-30' });
  assert.deepEqual(periodoDe('mes-anterior', '2027-01-05'), { chave: 'mes-anterior', de: '2026-12-01', ate: '2026-12-31' });
  assert.deepEqual(periodoDe('mes-anterior', '2028-03-10'), { chave: 'mes-anterior', de: '2028-02-01', ate: '2028-02-29' });
  assert.deepEqual(periodoDe('7d', '2026-12-18'), { chave: '7d', de: '2026-12-12', ate: '2026-12-18' });
});

test('sem o Nico ligado: Diretor vê os clientes sem números; gestor sem cliente não vê nada', async () => {
  let r = await diretor('GET', '/api/clientes/financeiro');
  assert.equal(r.status, 200);
  assert.equal(r.json.nico.configurado, false);
  assert.equal(r.json.clientes.length, 3);
  assert.ok(r.json.clientes.every((c) => !c.numeros));
  r = await bia('GET', '/api/clientes/financeiro');
  assert.equal(r.status, 200);
  assert.equal(r.json.clientes.length, 0);
  assert.equal(chamadas.length, 0, 'não chama o Nico sem configuração');
});

test('só o Diretor liga o Nico, marca gestores e liga restaurantes', async () => {
  let r = await bia('PUT', '/api/ajustes/plataforma-nico', { url: NICO, chave: CHAVE_TESTE });
  assert.equal(r.status, 403);
  r = await bia('PUT', `/api/clientes/${ids.alfa}/gestores`, { gestores: [ids.bia] });
  assert.equal(r.status, 403);
  r = await bia('PUT', `/api/clientes/${ids.alfa}/nico`, { restaurante_id: 'r1' });
  assert.equal(r.status, 403);
  r = await bia('GET', '/api/nico-plataforma/restaurantes');
  assert.equal(r.status, 403);
});

test('ligar o Nico: confere endereço e chave; a chave nunca volta ao navegador', async () => {
  let r = await diretor('PUT', '/api/ajustes/plataforma-nico', { url: 'http://nico.exemplo.test', chave: CHAVE_TESTE });
  assert.equal(r.status, 400, 'sem https');
  r = await diretor('PUT', '/api/ajustes/plataforma-nico', { url: NICO, chave: 'sk-errada' });
  assert.equal(r.status, 400, 'formato da chave');
  r = await diretor('PUT', '/api/ajustes/plataforma-nico', { url: NICO, chave: `nico_${'x'.repeat(43)}` });
  assert.equal(r.status, 400, 'chave recusada pelo Nico');
  assert.match(r.json.error, /recusou/);

  r = await diretor('PUT', '/api/ajustes/plataforma-nico', { url: `${NICO}/api/v1/`, chave: CHAVE_TESTE });
  assert.equal(r.status, 200);
  assert.equal(r.json.plataformaNico.configurado, true);
  assert.equal(r.json.plataformaNico.url, NICO, 'limpa o /api/v1 do fim');
  assert.equal(r.json.plataformaNico.conta, 'GTR');
  assert.deepEqual(r.json.plataformaNico.escoposFaltando, []);
  assert.ok(!r.texto.includes(CHAVE_TESTE));

  // Trocar só o endereço igual com a chave em branco mantém a chave salva
  r = await diretor('PUT', '/api/ajustes/plataforma-nico', { url: NICO, chave: '' });
  assert.equal(r.status, 200);

  r = await diretor('GET', '/api/ajustes');
  assert.equal(r.json.plataformaNico.configurado, true);
  assert.ok(!r.texto.includes(CHAVE_TESTE), 'Ajustes não devolve a chave');
});

test('Diretor marca os gestores e o restaurante de cada cliente', async () => {
  let r = await diretor('PUT', `/api/clientes/${ids.alfa}/gestores`, { gestores: [ids.bia] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.cliente.gestores, [ids.bia]);
  r = await diretor('PUT', `/api/clientes/${ids.beta}/gestores`, { gestores: [ids.bia, ids.caio, ids.caio] });
  assert.deepEqual(r.json.cliente.gestores.sort(), [ids.bia, ids.caio].sort(), 'sem repetir');
  r = await diretor('PUT', `/api/clientes/${ids.gama}/gestores`, { gestores: [ids.dora] });
  assert.equal(r.status, 400, 'Diretor não entra como gestor');
  r = await diretor('PUT', `/api/clientes/${ids.gama}/gestores`, { gestores: 'bia' });
  assert.equal(r.status, 400);

  r = await diretor('GET', '/api/nico-plataforma/restaurantes');
  assert.deepEqual(r.json.restaurantes.map((x) => x.nome), ['Pizzaria Alfa', 'Padaria Beta']);

  r = await diretor('PUT', `/api/clientes/${ids.alfa}/nico`, { restaurante_id: 'r1' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.cliente.nico, { id: 'r1', nome: 'Pizzaria Alfa' });
  r = await diretor('PUT', `/api/clientes/${ids.beta}/nico`, { restaurante_id: 'r1' });
  assert.equal(r.status, 409, 'um restaurante para um cliente só');
  r = await diretor('PUT', `/api/clientes/${ids.beta}/nico`, { restaurante_id: 'r9' });
  assert.equal(r.status, 404);
  r = await diretor('PUT', `/api/clientes/${ids.beta}/nico`, { restaurante_id: 'r2' });
  assert.equal(r.status, 200);

  // A lista de clientes de todo mundo já traz gestores e ligação
  r = await caio('GET', '/api/clientes');
  const beta = r.json.clientes.find((c) => c.id === ids.beta);
  assert.equal(beta.nico.id, 'r2');
});

test('cada gestor vê só os seus clientes, com os números do Nico; o Diretor vê todos', async () => {
  chamadas.length = 0;
  let r = await bia('GET', '/api/clientes/financeiro');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.clientes.map((c) => c.name).sort(), ['Padaria Beta', 'Pizzaria Alfa']);
  const alfa = r.json.clientes.find((c) => c.id === ids.alfa);
  assert.equal(alfa.numeros.faturamento, 1000.5);
  assert.equal(alfa.numeros.pedidos, 20);
  assert.equal(alfa.numeros.liquido, 820.1);
  assert.deepEqual(alfa.numeros.proximoRepasse, { data: '2026-12-23', valor: 400 });
  assert.equal(alfa.numeros.cancelados, 2);
  assert.equal(alfa.numeros.semFinancas, false);
  const beta = r.json.clientes.find((c) => c.id === ids.beta);
  assert.equal(beta.numeros.semFinancas, true, 'loja sem o app de Finanças');
  assert.equal(beta.numeros.liquido, null, 'sem Finanças o líquido fica em branco, não zero');

  // Mês atual por padrão, filtrando pelo restaurante
  const vendas = chamadas.find((c) => c.caminho === 'relatorios/vendas' && c.q.restaurante === 'r1');
  assert.equal(vendas.q.de, periodoDe('mes').de);
  assert.equal(vendas.q.ate, periodoDe('mes').ate);

  r = await caio('GET', '/api/clientes/financeiro');
  assert.deepEqual(r.json.clientes.map((c) => c.name), ['Padaria Beta']);

  r = await diretor('GET', '/api/clientes/financeiro');
  assert.equal(r.json.clientes.length, 3);
  const gama = r.json.clientes.find((c) => c.id === ids.gama);
  assert.equal(gama.nico, null);
  assert.equal(gama.numeros, undefined);
  assert.ok(!r.texto.includes(CHAVE_TESTE));
});

test('números ficam em cache; outro período busca de novo', async () => {
  chamadas.length = 0;
  await bia('GET', '/api/clientes/financeiro?periodo=mes');
  assert.equal(chamadas.length, 0, 'mesmo período: veio do cache');
  await bia('GET', '/api/clientes/financeiro?periodo=mes-anterior');
  const anterior = periodoDe('mes-anterior');
  assert.ok(chamadas.length > 0);
  assert.ok(chamadas.every((c) => c.q.de === anterior.de && c.q.ate === anterior.ate));
});

test('se uma parte falha no Nico, as outras aparecem com o aviso', async () => {
  falhar.financeiro = true;
  try {
    const r = await bia('GET', '/api/clientes/financeiro?periodo=7d');
    const alfa = r.json.clientes.find((c) => c.id === ids.alfa);
    assert.equal(alfa.numeros.faturamento, 1000.5);
    assert.equal(alfa.numeros.liquido, null);
    assert.equal(alfa.numeros.avisos.length, 1);
    assert.match(alfa.numeros.avisos[0], /^Financeiro: .*escopo financeiro/);
  } finally {
    falhar.financeiro = false;
  }
});

test('cliente desativado some da aba; desligar o Nico tira os números', async () => {
  let r = await diretor('PATCH', `/api/clientes/${ids.beta}`, { active: false });
  assert.equal(r.status, 200);
  r = await caio('GET', '/api/clientes/financeiro');
  assert.equal(r.json.clientes.length, 0);

  r = await diretor('DELETE', '/api/ajustes/plataforma-nico');
  assert.equal(r.json.plataformaNico.configurado, false);
  r = await bia('GET', '/api/clientes/financeiro');
  assert.equal(r.json.nico.configurado, false);
  assert.ok(r.json.clientes.every((c) => !c.numeros));
});
