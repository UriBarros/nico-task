// Nico, a plataforma de lojas da Aceleradora (iFood e 99Food): de lá vem o financeiro da aba Clientes.
// A API do Nico é só de leitura (GET /api/v1/...), com uma chave criada em API › Minhas chaves.
// Endereço e chave ficam em Ajustes (chave cifrada, nunca volta ao navegador) ou no .env
// (NICO_API_URL e NICO_API_KEY). Os números ficam em cache para não gastar o limite da chave (120/min).
import { db, lerAjuste, gravarAjuste, agoraIso } from './db.mjs';
import { ErroHttp } from './comum.mjs';
import { cifrar, decifrar, mascarar } from './segredos.mjs';
import { hoje, somarDias } from './datas.mjs';

const AJUSTE = 'plataforma_nico';
const FORMATO_CHAVE = /^nico_[A-Za-z0-9_-]{43}$/;
const ESCOPOS_NECESSARIOS = ['lojas', 'relatorios', 'financeiro'];
const NOME_ESCOPO = { lojas: 'Lojas e restaurantes', relatorios: 'Relatórios', financeiro: 'Financeiro' };
const TEMPO_LIMITE_MS = 20_000;
const CACHE_NUMEROS_MS = 15 * 60 * 1000;
const CACHE_RESTAURANTES_MS = 10 * 60 * 1000;
const RESTAURANTES_AO_MESMO_TEMPO = 4;

// ─── Configuração ───────────────────────────────────────────────────────────
const limparUrl = (u) => String(u ?? '').trim().replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '');

function configuracao() {
  const salvo = lerAjuste(AJUSTE, null);
  const chaveTela = salvo?.chave ? decifrar(salvo.chave) : '';
  if (salvo?.url && chaveTela) return { url: salvo.url, chave: chaveTela, origem: 'painel', conta: salvo.conta ?? null, escopos: salvo.escopos ?? [] };
  if (process.env.NICO_API_URL && process.env.NICO_API_KEY) {
    return { url: limparUrl(process.env.NICO_API_URL), chave: process.env.NICO_API_KEY.trim(), origem: 'env', conta: null, escopos: null };
  }
  return null;
}

export const plataformaConfigurada = () => Boolean(configuracao());

export function plataformaPublica() {
  const c = configuracao();
  const salvo = lerAjuste(AJUSTE, null);
  const faltam = c?.escopos ? ESCOPOS_NECESSARIOS.filter((e) => !c.escopos.includes(e)) : [];
  return {
    configurado: Boolean(c),
    origem: c?.origem ?? null,
    url: c?.url ?? salvo?.url ?? '',
    chaveMascarada: c ? mascarar(c.chave) : '',
    chaveIlegivel: Boolean(salvo?.chave && !decifrar(salvo.chave)),
    conta: c?.conta ?? null,
    escoposFaltando: faltam.map((e) => NOME_ESCOPO[e]),
    verificado_em: salvo?.verificado_em ?? null,
  };
}

/** Confere endereço e chave na API (GET /chave) e só então salva. */
export async function salvarPlataforma({ url, chave } = {}) {
  const endereco = limparUrl(url);
  let u;
  try {
    u = new URL(endereco);
  } catch {
    throw new ErroHttp(400, 'Endereço inválido. Ex.: https://nico.suaempresa.com.br');
  }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new ErroHttp(400, 'O endereço do Nico precisa começar com https://');

  const salvo = lerAjuste(AJUSTE, null);
  const novaChave = String(chave ?? '').trim();
  // Chave em branco com endereço igual: mantém a chave salva (só reconfere)
  const chaveUsada = novaChave || (salvo?.chave && salvo.url === endereco ? decifrar(salvo.chave) : '');
  if (!FORMATO_CHAVE.test(chaveUsada)) {
    throw new ErroHttp(400, 'Chave inválida. A chave do Nico começa com nico_ (crie em Nico › API › Minhas chaves).');
  }

  const r = await pedir({ url: endereco, chave: chaveUsada }, 'chave');
  const escopos = Array.isArray(r?.dados?.escopos) ? r.dados.escopos : [];
  const conta = r?.dados?.conta?.nome ?? r?.dados?.conta?.name ?? null;
  gravarAjuste(AJUSTE, { url: endereco, chave: cifrar(chaveUsada), conta, escopos, verificado_em: agoraIso() });
  limparCache();
  return plataformaPublica();
}

export function removerPlataforma() {
  db.prepare('DELETE FROM settings WHERE key = ?').run(AJUSTE);
  limparCache();
  return plataformaPublica();
}

// ─── Chamadas ───────────────────────────────────────────────────────────────
async function pedir(cfg, caminho, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const endereco = `${cfg.url}/api/v1/${caminho}${q.size ? `?${q}` : ''}`;
  let resp;
  try {
    resp = await fetch(endereco, {
      headers: { Authorization: `Bearer ${cfg.chave}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (e) {
    const tempo = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw new ErroHttp(502, tempo ? 'O Nico demorou demais para responder.' : 'Não consegui falar com o Nico. Confira o endereço em Ajustes.');
  }
  let json = null;
  try {
    json = await resp.json();
  } catch {
    json = null;
  }
  if (!resp.ok) {
    const msg = json?.erro?.mensagem;
    if (resp.status === 401) throw new ErroHttp(400, 'O Nico recusou a chave (inválida ou revogada). Crie outra em Nico › API › Minhas chaves.');
    if (resp.status === 403) throw new ErroHttp(400, msg || 'A chave do Nico não tem permissão para essa consulta.');
    if (resp.status === 429) throw new ErroHttp(503, 'A chave do Nico chegou no limite de consultas. Tente de novo em um minuto.');
    if (resp.status === 404 && !json) throw new ErroHttp(502, 'Esse endereço não parece ser o Nico (a API não respondeu).');
    throw new ErroHttp(502, msg ? `Nico: ${msg}` : `O Nico respondeu com erro ${resp.status}.`);
  }
  return json;
}

function exigirConfiguracao() {
  const c = configuracao();
  if (!c) throw new ErroHttp(503, 'O Nico ainda não está ligado: o Diretor coloca o endereço e a chave em Ajustes.');
  return c;
}

// ─── Cache ──────────────────────────────────────────────────────────────────
const cache = new Map();
function limparCache() {
  cache.clear();
}
async function emCache(chave, validadeMs, buscar) {
  const achado = cache.get(chave);
  if (achado && achado.ate > Date.now()) return achado.valor;
  // Duas telas abertas ao mesmo tempo dividem a mesma busca
  if (achado?.buscando) return achado.buscando;
  const buscando = buscar();
  cache.set(chave, { ...achado, buscando });
  try {
    const valor = await buscando;
    cache.set(chave, { valor, ate: Date.now() + validadeMs });
    return valor;
  } catch (e) {
    cache.delete(chave);
    throw e;
  }
}

// ─── Consultas ──────────────────────────────────────────────────────────────
/** Restaurantes da conta do Nico, com as lojas de cada um (para ligar ao cliente). */
export async function listarRestaurantes() {
  const cfg = exigirConfiguracao();
  return emCache(`restaurantes|${cfg.url}`, CACHE_RESTAURANTES_MS, async () => {
    const todos = [];
    for (let pagina = 1; pagina <= 20; pagina++) {
      const r = await pedir(cfg, 'restaurantes', { limite: 500, pagina });
      const dados = Array.isArray(r?.dados) ? r.dados : [];
      todos.push(...dados);
      if (!r?.paginacao || pagina >= r.paginacao.paginas) break;
    }
    return todos.map((x) => ({
      id: String(x.id),
      nome: String(x.nome ?? ''),
      lojas: (Array.isArray(x.lojas) ? x.lojas : []).map((l) => ({ nome: String(l.nome ?? ''), plataforma: l.plataforma ?? null })),
    }));
  });
}

export async function buscarRestaurante(id) {
  const lista = await listarRestaurantes();
  return lista.find((r) => r.id === String(id)) ?? null;
}

/** Períodos da aba Clientes. */
export function periodoDe(chave, base = hoje()) {
  const [a, m] = base.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  if (chave === '7d') return { chave, de: somarDias(base, -6), ate: base };
  if (chave === 'mes-anterior') {
    const ano = m === 1 ? a - 1 : a;
    const mes = m === 1 ? 12 : m - 1;
    const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    return { chave, de: `${ano}-${pad(mes)}-01`, ate: `${ano}-${pad(mes)}-${pad(ultimo)}` };
  }
  return { chave: 'mes', de: `${a}-${pad(m)}-01`, ate: base };
}

const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Números de um restaurante no período. Cada parte é buscada à parte: se uma falhar (ex.: a chave não tem
 * o escopo Financeiro), as outras aparecem e a falha vai em `avisos`.
 */
export async function numerosDoRestaurante(restauranteId, periodo) {
  const cfg = exigirConfiguracao();
  const chave = `numeros|${cfg.url}|${restauranteId}|${periodo.de}|${periodo.ate}`;
  return emCache(chave, CACHE_NUMEROS_MS, async () => {
    const params = { restaurante: restauranteId, de: periodo.de, ate: periodo.ate };
    const [vendas, cancel, fin] = await Promise.allSettled([
      pedir(cfg, 'relatorios/vendas', params),
      pedir(cfg, 'relatorios/cancelamentos', params),
      pedir(cfg, 'financeiro/resumo', params),
    ]);
    const avisos = [];
    const out = {
      faturamento: null,
      pedidos: null,
      ticketMedio: null,
      liquido: null,
      proximoRepasse: null,
      cancelados: null,
      valorCancelado: null,
      taxaCancelamento: null,
      semFinancas: false,
    };
    if (vendas.status === 'fulfilled') {
      const d = vendas.value?.dados ?? {};
      out.faturamento = numero(d.receita);
      out.pedidos = numero(d.pedidos);
      out.ticketMedio = numero(d.ticketMedio);
    } else avisos.push(`Vendas: ${vendas.reason?.message ?? 'erro'}`);
    if (cancel.status === 'fulfilled') {
      const d = cancel.value?.dados ?? {};
      out.cancelados = numero(d.cancelados);
      out.valorCancelado = numero(d.valorCancelado);
      out.taxaCancelamento = numero(d.taxa);
    } else avisos.push(`Cancelamentos: ${cancel.reason?.message ?? 'erro'}`);
    if (fin.status === 'fulfilled') {
      const d = fin.value?.dados ?? {};
      const comFinancas = Array.isArray(d.porRestaurante) && d.porRestaurante.length > 0;
      const semFinancas = Array.isArray(d.lojasSemFinanceiro) && d.lojasSemFinanceiro.length > 0;
      // Sem nenhuma loja com o app de Finanças liberado, o líquido não existe (não é zero)
      out.semFinancas = semFinancas && !comFinancas;
      out.liquido = out.semFinancas ? null : numero(d.liquido);
      out.proximoRepasse = d.proximoRepasse?.data ? { data: String(d.proximoRepasse.data), valor: numero(d.proximoRepasse.valor) } : null;
    } else avisos.push(`Financeiro: ${fin.reason?.message ?? 'erro'}`);
    // Tudo falhou: não guarda em cache, para tentar de novo na próxima abertura
    if (avisos.length === 3) throw new ErroHttp(502, avisos[0].replace(/^Vendas: /, ''));
    return { ...out, avisos };
  });
}

/** Busca vários restaurantes com no máximo 4 ao mesmo tempo (o limite da chave é 120 consultas/min). */
export async function numerosDeVarios(ids, periodo) {
  const resultado = new Map();
  let i = 0;
  const trabalhar = async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try {
        resultado.set(id, { numeros: await numerosDoRestaurante(id, periodo) });
      } catch (e) {
        resultado.set(id, { erro: e.message || 'Erro ao buscar no Nico.' });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(RESTAURANTES_AO_MESMO_TEMPO, ids.length) }, trabalhar));
  return resultado;
}
