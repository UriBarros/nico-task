// Agenda de visitas: permissões, repetição, importação da planilha e Google Agenda (simulado).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.NICO_DB = ':memory:';
process.env.NICO_WHATSAPP_FALSO = '1';
process.env.TZ_OPERACAO = 'America/Fortaleza';
process.env.GOOGLE_CLIENT_ID = 'cliente-teste.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'segredo-teste';
process.env.APP_URL = 'http://localhost:5176';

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
    const idToken = `x.${Buffer.from(JSON.stringify({ email: 'bia@gmail.test' })).toString('base64url')}.y`;
    return resp(200, { access_token: 'acesso-1', expires_in: 3600, refresh_token: 'refresh-1', id_token: idToken });
  }
  if (u.includes('/calendar/v3/')) {
    if (metodo === 'POST') return resp(200, { id: `ev${proximoEvento++}` });
    if (metodo === 'PATCH') return resp(200, { id: u.split('/').pop() });
    if (metodo === 'DELETE') return resp(204);
  }
  return resp(404, {});
};

const { criarApp } = await import('../server/index.mjs');
const { ligarGoogle, filaGoogleVazia, eventoDaVisita } = await import('../server/google.mjs');
const { datasDaRepeticao, semanaDoMes, lerCelula, lerPlanilha, HORIZONTE_DIAS } = await import('../server/visitas.mjs');
const { hoje, somarDias } = await import('../server/datas.mjs');

let servidor;
let BASE;
before(async () => {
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
const bia = cliente();
const caio = cliente();
const ids = {};
const base = hoje();
const periodo = (de, ate) => `/api/visitas?de=${de}&ate=${ate}`;

test('preparar equipe e clientes', async () => {
  let r = await diretor('POST', '/api/primeira-conta', { name: 'Dora Diretora', email: 'dora@todo.test', password: 'senha123' });
  assert.equal(r.status, 201);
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
});

test('repetição: semanal, quinzenal e mensal na mesma semana do mês', () => {
  assert.deepEqual(datasDaRepeticao({ rule: 'semanal', start_date: '2026-12-02' }, '2026-12-01', '2026-12-20'), ['2026-12-02', '2026-12-09', '2026-12-16']);
  assert.deepEqual(datasDaRepeticao({ rule: 'quinzenal', start_date: '2026-12-02' }, '2026-12-01', '2026-12-31'), ['2026-12-02', '2026-12-16', '2026-12-30']);
  // 1ª quinta do mês
  assert.equal(semanaDoMes('2026-11-05'), 1);
  assert.deepEqual(datasDaRepeticao({ rule: 'mensal', start_date: '2026-11-05' }, '2026-11-01', '2027-02-28'), ['2026-11-05', '2026-12-03', '2027-01-07', '2027-02-04']);
  // última segunda do mês
  assert.equal(semanaDoMes('2026-11-30'), 5);
  assert.deepEqual(datasDaRepeticao({ rule: 'mensal', start_date: '2026-11-30' }, '2026-11-01', '2027-01-31'), ['2026-11-30', '2026-12-28', '2027-01-25']);
  // termina na data final
  assert.deepEqual(datasDaRepeticao({ rule: 'semanal', start_date: '2026-12-02', end_date: '2026-12-10' }, '2026-12-01', '2026-12-31'), ['2026-12-02', '2026-12-09']);
});

test('gestor marca visita só para si; Diretor marca para qualquer um', async () => {
  let r = await bia('POST', '/api/visitas', { client_id: ids.alfa, day: base, shift: 'manha', notes: 'Levar cardápio novo' });
  assert.equal(r.status, 201);
  assert.equal(r.json.visita.user_id, ids.bia);
  assert.equal(r.json.visita.client_name, 'Pizzaria Alfa');
  assert.equal(r.json.visita.status, 'planned');
  ids.v1 = r.json.visita.id;

  r = await bia('POST', '/api/visitas', { user_id: ids.caio, client_id: ids.alfa, day: base, shift: 'tarde' });
  assert.equal(r.status, 403);
  r = await bia('POST', '/api/visitas', { client_id: ids.alfa, day: base, shift: 'madrugada' });
  assert.equal(r.status, 400);
  r = await bia('POST', '/api/visitas', { day: base, shift: 'tarde' });
  assert.equal(r.status, 400, 'cliente é obrigatório');

  r = await diretor('POST', '/api/visitas', { user_id: ids.caio, client_id: ids.beta, day: base, shift: 'noite' });
  assert.equal(r.status, 201);
  ids.vCaio = r.json.visita.id;

  // Cada gestor vê só as suas; o Diretor vê todas e filtra por pessoa
  r = await bia('GET', periodo(base, base));
  assert.deepEqual(r.json.visitas.map((v) => v.id), [ids.v1]);
  r = await caio('PATCH', `/api/visitas/${ids.v1}`, { status: 'done' });
  assert.equal(r.status, 404, 'gestor não mexe na visita de outro');
  r = await diretor('GET', periodo(base, base));
  assert.equal(r.json.visitas.length, 2);
  r = await diretor('GET', `${periodo(base, base)}&pessoa=${ids.caio}`);
  assert.deepEqual(r.json.visitas.map((v) => v.id), [ids.vCaio]);

  r = await diretor('GET', periodo(base, somarDias(base, 200)));
  assert.equal(r.status, 400, 'período grande demais');
});

test('marcar como feita e mudar o turno', async () => {
  const r = await bia('PATCH', `/api/visitas/${ids.v1}`, { status: 'done', shift: 'tarde' });
  assert.equal(r.status, 200);
  assert.equal(r.json.visita.status, 'done');
  assert.equal(r.json.visita.shift, 'tarde');
});

test('repetição semanal grava as visitas até o horizonte e muda as próximas juntas', async () => {
  const inicio = somarDias(base, 1);
  let r = await bia('POST', '/api/visitas', { client_id: ids.beta, day: inicio, shift: 'manha', repetir: 'semanal' });
  assert.equal(r.status, 201);
  assert.equal(r.json.visita.day, inicio);
  assert.equal(r.json.visita.serie.rule, 'semanal');
  const esperado = Math.floor((HORIZONTE_DIAS - 1) / 7) + 1;
  assert.ok(r.json.criadas >= esperado - 1 && r.json.criadas <= esperado + 1, `criadas: ${r.json.criadas}`);

  r = await bia('GET', periodo(inicio, somarDias(inicio, 21)));
  const daSerie = r.json.visitas.filter((v) => v.series_id);
  assert.deepEqual(daSerie.map((v) => v.day), [inicio, somarDias(inicio, 7), somarDias(inicio, 14), somarDias(inicio, 21)]);

  // Muda o cliente desta e das próximas a partir da 2ª visita
  r = await bia('PATCH', `/api/visitas/${daSerie[1].id}`, { client_id: ids.alfa, aplicarNasProximas: true });
  assert.equal(r.status, 200);
  r = await bia('GET', periodo(inicio, somarDias(inicio, 21)));
  const depois = r.json.visitas.filter((v) => v.series_id);
  assert.deepEqual(depois.map((v) => v.client_name), ['Padaria Beta', 'Pizzaria Alfa', 'Pizzaria Alfa', 'Pizzaria Alfa']);

  // Olhar mais à frente que o horizonte estende a repetição
  const longe = somarDias(base, HORIZONTE_DIAS + 60);
  r = await bia('GET', periodo(somarDias(longe, -6), longe));
  assert.equal(r.json.visitas.filter((v) => v.series_id).length, 1);

  // Excluir esta e as próximas encerra a repetição
  r = await bia('DELETE', `/api/visitas/${depois[2].id}?proximas=1`);
  assert.equal(r.status, 200);
  assert.ok(r.json.apagadas > 2);
  r = await bia('GET', periodo(inicio, somarDias(inicio, 60)));
  assert.deepEqual(r.json.visitas.filter((v) => v.series_id).map((v) => v.day), [inicio, somarDias(inicio, 7)]);
  r = await bia('GET', periodo(somarDias(longe, -6), longe));
  assert.equal(r.json.visitas.length, 0, 'repetição encerrada não volta');
});

test('lê as células da planilha', () => {
  assert.deepEqual(lerCelula('Loja Teste — escritório'), [{ cliente: 'Loja Teste', obs: 'escritório' }]);
  assert.deepEqual(lerCelula('Loja A + Raiz / Seu B'), [
    { cliente: 'Loja A', obs: '' },
    { cliente: 'Raiz / Seu B', obs: '' },
  ]);
  assert.deepEqual(lerCelula('Loja A/Doc + Loja C (a partir das 17h)'), [
    { cliente: 'Loja A/Doc', obs: 'a partir das 17h' },
    { cliente: 'Loja C', obs: 'a partir das 17h' },
  ]);
  assert.deepEqual(lerCelula('Dom Teste (cedo)'), [{ cliente: 'Dom Teste', obs: 'cedo' }]);
  assert.deepEqual(lerCelula(''), []);

  const texto = [
    'AGENDA DE VISITAS',
    'DATA\tDIA\t☀️ MANHÃ\t🌤️ TARDE\t🌙 NOITE\tLOJA DA NOITE',
    '23/10/2026\tSexta\t\tLoja A\tLoja B — loja\tA definir',
    '05/11/2026\tQuinta\tLoja C / D\tLoja E\tLoja F',
    'linha qualquer',
  ].join('\n');
  const itens = lerPlanilha(texto);
  assert.deepEqual(
    itens.map((i) => `${i.day} ${i.shift} ${i.cliente} [${i.notes}]`),
    [
      '2026-10-23 tarde Loja A []',
      '2026-10-23 noite Loja B [loja; Loja da noite: A definir]',
      '2026-11-05 manha Loja C / D []',
      '2026-11-05 tarde Loja E []',
      '2026-11-05 noite Loja F []',
    ],
  );
  assert.throws(() => lerPlanilha('23/10/2026 Sexta Loja A'), /Copie as células/);
});

test('importar: prévia, gravação e sem repetir na segunda vez', async () => {
  const amanha = somarDias(base, 1);
  const br = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
  const texto = [
    'DATA\tDIA\tMANHÃ\tTARDE\tNOITE\tOBSERVAÇÃO',
    `${br(somarDias(base, -3))}\tX\tPizzaria Alfa\t\t`,
    `${br(amanha)}\tX\tPizzaria Alfa\tLoja Gama + Padaria Beta\t\tRemanejada`,
    `${br(somarDias(base, 8))}\tX\t\t\tLoja Gama`,
    `${br(somarDias(base, 9))}\tX\tPIZZARIA ALFA\t\tpadaria-beta`,
  ].join('\n');

  let r = await caio('POST', '/api/visitas/importar', { user_id: ids.bia, texto });
  assert.equal(r.status, 403, 'gestor não importa para outro');

  r = await diretor('POST', '/api/visitas/importar', { user_id: ids.caio, texto, simular: true });
  assert.equal(r.status, 200);
  assert.equal(r.json.lidas, 7);
  assert.equal(r.json.passadas, 1);
  assert.equal(r.json.novas.length, 6);
  assert.deepEqual(r.json.novas.slice(4).map((n) => n.cliente), ['Pizzaria Alfa', 'Padaria Beta'], 'nome escrito diferente casa com o cliente cadastrado');
  assert.deepEqual(r.json.clientesNovos, ['Loja Gama']);
  assert.equal(r.json.gravadas, 0);
  let lista = await diretor('GET', '/api/clientes');
  assert.ok(!lista.json.clientes.some((c) => c.name === 'Loja Gama'), 'a prévia não cria cliente');

  r = await diretor('POST', '/api/visitas/importar', { user_id: ids.caio, texto, simular: false });
  assert.equal(r.json.gravadas, 6);
  r = await caio('GET', periodo(amanha, somarDias(base, 8)));
  assert.deepEqual(
    r.json.visitas.map((v) => `${v.shift} ${v.client_name} [${v.notes ?? ''}]`),
    ['manha Pizzaria Alfa []', 'tarde Loja Gama []', 'tarde Padaria Beta [Remanejada]', 'noite Loja Gama []'],
  );

  r = await diretor('POST', '/api/visitas/importar', { user_id: ids.caio, texto, simular: false });
  assert.equal(r.json.gravadas, 0);
  assert.equal(r.json.repetidas, 6);
});

test('Google Agenda: visita vira evento no horário do turno e some quando é excluída', async () => {
  // Bia conecta a agenda
  let r = await bia('GET', '/api/google/conectar');
  const state = new URL(r.location).searchParams.get('state');
  r = await cliente()('GET', `/api/google/callback?code=abc&state=${state}`);
  assert.equal(r.location, '/perfil?google=ok');

  chamadasGoogle.length = 0;
  r = await bia('POST', '/api/visitas', { client_id: ids.alfa, day: somarDias(base, 2), shift: 'noite', notes: 'Conferir estoque' });
  const id = r.json.visita.id;
  await filaGoogleVazia();
  const criar = chamadasGoogle.find((c) => c.metodo === 'POST' && c.url.includes('/calendar/v3/'));
  assert.ok(criar, 'criou o evento');
  assert.equal(criar.corpo.summary, 'Visita: Pizzaria Alfa');
  assert.equal(criar.corpo.start.dateTime, `${somarDias(base, 2)}T18:00:00`);
  assert.equal(criar.corpo.end.dateTime, `${somarDias(base, 2)}T22:00:00`);
  assert.equal(criar.corpo.start.timeZone, 'America/Fortaleza');
  assert.match(criar.corpo.description, /Conferir estoque/);

  chamadasGoogle.length = 0;
  await bia('PATCH', `/api/visitas/${id}`, { status: 'done' });
  await filaGoogleVazia();
  const mudar = chamadasGoogle.find((c) => c.metodo === 'PATCH');
  assert.equal(mudar.corpo.summary, '✔ Visita: Pizzaria Alfa');

  chamadasGoogle.length = 0;
  await bia('DELETE', `/api/visitas/${id}`);
  await filaGoogleVazia();
  assert.ok(chamadasGoogle.some((c) => c.metodo === 'DELETE'), 'apagou o evento');

  // Visita de quem não conectou não chama o Google
  chamadasGoogle.length = 0;
  await diretor('POST', '/api/visitas', { user_id: ids.caio, client_id: ids.alfa, day: somarDias(base, 3), shift: 'manha' });
  await filaGoogleVazia();
  assert.equal(chamadasGoogle.length, 0);

  assert.equal(eventoDaVisita({ id: 'x', day: '2026-12-20', shift: 'manha', status: 'missed', client_name: 'Loja' }).summary, '✖ Visita: Loja');
});

test('Atividade: só Diretor vê, com visitas, tarefas e exclusões', async () => {
  // Uma tarefa criada, concluída e outra excluída
  let r = await diretor('POST', '/api/tarefas', { title: 'Revisar cardápio', assignee_id: ids.bia });
  const t1 = r.json.tarefa;
  await bia('PATCH', `/api/tarefas/${t1.id}`, { status: 'done' });
  r = await diretor('POST', '/api/tarefas', { title: 'Tarefa errada', assignee_id: ids.caio });
  await diretor('DELETE', `/api/tarefas/${r.json.tarefa.id}`);

  // Visita marcada, mudada, feita e excluída
  r = await bia('POST', '/api/visitas', { client_id: ids.beta, day: somarDias(base, 4), shift: 'manha' });
  const vid = r.json.visita.id;
  await bia('PATCH', `/api/visitas/${vid}`, { shift: 'tarde', notes: 'Levar banner' });
  await bia('PATCH', `/api/visitas/${vid}`, { status: 'missed' });

  r = await bia('GET', `/api/atividade?de=${base}&ate=${base}`);
  assert.equal(r.status, 403, 'gestor não vê a Atividade');
  r = await bia('GET', `/api/visitas/${vid}/historico`);
  assert.equal(r.status, 403, 'gestor não vê o histórico');

  r = await diretor('GET', `/api/visitas/${vid}/historico`);
  assert.equal(r.status, 200);
  const hist = r.json.historico.map((h) => `${h.author_name}: ${h.texto}`);
  assert.equal(hist.length, 3);
  assert.equal(hist[0], 'Bia Lima: marcou como não aconteceu');
  assert.equal(hist[1], 'Bia Lima: mudou turno manhã → tarde; observação vazio → Levar banner');
  assert.equal(hist[2], 'Bia Lima: marcou a visita');

  await bia('DELETE', `/api/visitas/${vid}`);

  r = await diretor('GET', `/api/atividade?de=${base}&ate=${base}`);
  assert.equal(r.status, 200);
  const textos = r.json.itens.map((i) => `${i.author_name}: ${i.texto}`);
  const tem = (re) => assert.ok(textos.some((t) => re.test(t)), `faltou ${re}\n${textos.join('\n')}`);
  tem(/^Dora Diretora: criou a tarefa #\d+ "Revisar cardápio" para Bia$/);
  tem(/^Bia Lima: concluiu a tarefa #\d+ "Revisar cardápio"$/);
  tem(/^Dora Diretora: excluiu a tarefa #\d+ "Tarefa errada"$/);
  tem(/^Bia Lima: excluiu a visita: Padaria Beta/);
  tem(/^Dora Diretora: importou 6 visitas da planilha para Caio/);
  tem(/^Bia Lima: marcou visita: Padaria Beta .* · toda semana \(\d+ visitas marcadas\)$/);
  tem(/^Dora Diretora: marcou visita de Caio: Padaria Beta/);
  const datas = r.json.itens.map((i) => i.created_at);
  assert.deepEqual(datas, [...datas].sort().reverse(), 'do mais novo para o mais velho');

  // Filtros: pessoa (quem fez ou de quem é) e tipo
  r = await diretor('GET', `/api/atividade?de=${base}&ate=${base}&pessoa=${ids.caio}`);
  assert.ok(r.json.itens.length > 0);
  assert.ok(r.json.itens.every((i) => !/Revisar cardápio/.test(i.texto)), 'tarefa da Bia não entra no filtro do Caio');
  r = await diretor('GET', `/api/atividade?de=${base}&ate=${base}&tipo=visitas`);
  assert.ok(r.json.itens.every((i) => i.entity === 'visit'));
  r = await diretor('GET', `/api/atividade?de=${base}&ate=${somarDias(base, 200)}`);
  assert.equal(r.status, 400);
});
