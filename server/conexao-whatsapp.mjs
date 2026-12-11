// Conexão com o WhatsApp que manda os avisos: Evolution Go, UAZAPI ou Evolution API (v2).
// O Diretor configura em Ajustes; o token fica cifrado no banco e nunca volta para o navegador.
// Sem nada salvo no painel, vale o .env (UAZAPI_URL/UAZAPI_TOKEN ou EVOLUTION_GO_URL/EVOLUTION_GO_TOKEN).
import { db, lerAjuste, gravarAjuste, agoraIso } from './db.mjs';
import { ErroHttp, textoLimpo } from './comum.mjs';
import { cifrar, decifrar, mascarar } from './segredos.mjs';

export const PROVEDORES = [
  {
    id: 'evolution_go',
    nome: 'Evolution Go',
    precisaInstancia: false,
    rotuloToken: 'Token da instância (apikey)',
    exemploUrl: 'https://evogo.suaempresa.com.br',
    ondePegar:
      'No Manager da Evolution Go, abra a instância e copie o token dela. Não use a GLOBAL_API_KEY: ela é de administração. O endereço é o mesmo do Manager, sem /manager no fim.',
  },
  {
    id: 'uazapi',
    nome: 'UAZAPI',
    precisaInstancia: false,
    rotuloToken: 'Token da instância',
    exemploUrl: 'https://suaempresa.uazapi.com',
    ondePegar: 'No painel da UAZAPI, abra a instância e copie o endereço do servidor e o token da instância.',
  },
  {
    id: 'evolution',
    nome: 'Evolution API (v2)',
    precisaInstancia: true,
    rotuloToken: 'API key',
    exemploUrl: 'https://evolution.suaempresa.com.br',
    ondePegar: 'No Manager da Evolution API, copie a API key e o nome exato da instância.',
  },
];

const CHAVE = 'whatsapp_conexao';
const CHAVE_VERIFICACAO = 'whatsapp_verificacao';
const provedor = (id) => PROVEDORES.find((p) => p.id === id) || null;

function daEnv() {
  const limpar = (u) => String(u).trim().replace(/\/+$/, '');
  if (process.env.EVOLUTION_GO_URL && process.env.EVOLUTION_GO_TOKEN) {
    return { provedor: 'evolution_go', url: limpar(process.env.EVOLUTION_GO_URL), instancia: '', token: process.env.EVOLUTION_GO_TOKEN, origem: 'env' };
  }
  if (process.env.UAZAPI_URL && process.env.UAZAPI_TOKEN) {
    return { provedor: 'uazapi', url: limpar(process.env.UAZAPI_URL), instancia: '', token: process.env.UAZAPI_TOKEN, origem: 'env' };
  }
  return null;
}

/** Conexão em uso, com o token em claro. Só para uso dentro do servidor. */
export function conexaoAtual() {
  const salvo = lerAjuste(CHAVE, null);
  if (salvo?.provedor && salvo.url && provedor(salvo.provedor)) {
    const token = decifrar(salvo.token);
    if (token) return { provedor: salvo.provedor, url: salvo.url, instancia: salvo.instancia || '', token, origem: 'painel' };
  }
  return daEnv();
}

/** O que a tela de Ajustes pode ver: tudo menos o token (vai só mascarado). */
export function conexaoPublica() {
  const c = conexaoAtual();
  const salvo = lerAjuste(CHAVE, null);
  return {
    configurado: Boolean(c),
    provedor: c?.provedor ?? null,
    provedorNome: c ? provedor(c.provedor)?.nome ?? c.provedor : null,
    url: c?.url ?? '',
    instancia: c?.instancia ?? '',
    tokenMascarado: c ? mascarar(c.token) : '',
    origem: c?.origem ?? null,
    // Token salvo que não decifra mais (ex.: data/.secret.key trocado): precisa digitar de novo
    tokenIlegivel: Boolean(salvo?.token && !decifrar(salvo.token)),
    verificacao: c ? lerAjuste(CHAVE_VERIFICACAO, null) : null,
    provedores: PROVEDORES,
  };
}

export function validarUrl(texto) {
  const bruto = String(texto ?? '').trim();
  if (!bruto) throw new ErroHttp(400, 'Informe o endereço do servidor.');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(bruto) && !/^https?:\/\//i.test(bruto)) {
    throw new ErroHttp(400, 'O endereço precisa começar com http:// ou https://');
  }
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`);
  } catch {
    throw new ErroHttp(400, 'Endereço inválido. Ex.: https://evogo.suaempresa.com.br');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new ErroHttp(400, 'O endereço precisa começar com http:// ou https://');
  if (u.username || u.password) throw new ErroHttp(400, 'Não coloque usuário e senha no endereço: o token vai no campo próprio.');
  return `${u.origin}${u.pathname.replace(/\/+$/, '').replace(/\/manager$/i, '')}`;
}

export function salvarConexao(entrada = {}) {
  const prov = provedor(entrada.provedor);
  if (!prov) throw new ErroHttp(400, 'Escolha o provedor: Evolution Go, UAZAPI ou Evolution API.');
  const url = validarUrl(entrada.url);
  const instancia = textoLimpo(entrada.instancia, 120) || '';
  if (prov.precisaInstancia && !instancia) throw new ErroHttp(400, 'Informe o nome da instância.');

  const salvo = lerAjuste(CHAVE, null);
  const tokenNovo = String(entrada.token ?? '').trim();
  let token;
  if (tokenNovo) {
    if (tokenNovo.length > 512 || /\s/.test(tokenNovo)) throw new ErroHttp(400, 'Token inválido: cole só o token, sem espaços.');
    token = cifrar(tokenNovo);
  } else if (salvo?.token && salvo.provedor === prov.id && decifrar(salvo.token)) {
    token = salvo.token; // campo em branco = mantém o token já salvo
  } else {
    throw new ErroHttp(400, `Informe o ${prov.rotuloToken.toLowerCase()}.`);
  }
  gravarAjuste(CHAVE, { provedor: prov.id, url, instancia: prov.precisaInstancia ? instancia : '', token, atualizado_em: agoraIso() });
  db.prepare('DELETE FROM settings WHERE key = ?').run(CHAVE_VERIFICACAO);
  return conexaoPublica();
}

export function removerConexao() {
  db.prepare('DELETE FROM settings WHERE key IN (?, ?)').run(CHAVE, CHAVE_VERIFICACAO);
  return conexaoPublica();
}

// ─── Pedidos para cada provedor (funções puras: dá para testar sem rede) ────
const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };

/** Tentativas de envio em ordem. A segunda só é usada se a primeira der 404 (rota de versão antiga). */
export function montarEnvio(c, numero, texto, { atrasoMs = 0 } = {}) {
  // delay: os três provedores mostram "digitando…" por esse tempo antes de mandar
  const corpo = JSON.stringify({ number: String(numero), text: String(texto), ...(atrasoMs > 0 ? { delay: atrasoMs } : {}) });
  if (c.provedor === 'evolution_go') {
    const headers = { ...JSON_HEADERS, apikey: c.token };
    return [
      { metodo: 'POST', url: `${c.url}/send/text`, headers, corpo },
      { metodo: 'POST', url: `${c.url}/message/sendText`, headers, corpo },
    ];
  }
  if (c.provedor === 'evolution') {
    return [{ metodo: 'POST', url: `${c.url}/message/sendText/${encodeURIComponent(c.instancia)}`, headers: { ...JSON_HEADERS, apikey: c.token }, corpo }];
  }
  return [{ metodo: 'POST', url: `${c.url}/send/text`, headers: { ...JSON_HEADERS, token: c.token }, corpo }];
}

export function montarStatus(c) {
  if (c.provedor === 'evolution_go') return { metodo: 'GET', url: `${c.url}/instance/status`, headers: { Accept: 'application/json', apikey: c.token } };
  if (c.provedor === 'evolution') {
    return { metodo: 'GET', url: `${c.url}/instance/connectionState/${encodeURIComponent(c.instancia)}`, headers: { Accept: 'application/json', apikey: c.token } };
  }
  return { metodo: 'GET', url: `${c.url}/instance/status`, headers: { Accept: 'application/json', token: c.token } };
}

const numeroDoJid = (jid) => {
  const d = String(typeof jid === 'object' && jid ? jid.user ?? '' : jid ?? '').split(/[:@]/)[0].replace(/\D/g, '');
  return d.length >= 10 ? d : null;
};

/** Lê a resposta de status de cada provedor: { conectado, numero, nome }. */
export function lerStatus(prov, j) {
  if (!j || typeof j !== 'object') return { conectado: null, numero: null, nome: null };
  if (prov === 'evolution_go') {
    const d = j.data ?? j;
    return { conectado: d.connected === true && d.loggedIn !== false, numero: numeroDoJid(d.myJid ?? d.jid), nome: d.name || null };
  }
  if (prov === 'evolution') {
    const estado = j.instance?.state ?? j.state;
    return { conectado: estado === 'open', numero: null, nome: j.instance?.instanceName || null };
  }
  const inst = j.instance ?? {};
  const st = j.status ?? {};
  const conectado = inst.status === 'connected' || (st.connected === true && st.loggedIn !== false);
  return { conectado, numero: numeroDoJid(st.jid ?? inst.owner), nome: inst.profileName || inst.name || null };
}

/**
 * Pedido para baixar a mídia de uma mensagem recebida.
 * Evolution Go: manda o objeto da mensagem (imageMessage/audioMessage/documentMessage) de volta.
 * UAZAPI e Evolution API: basta o id da mensagem.
 */
export function montarDownload(c, { id, tipo, mensagem }) {
  const json = (o) => JSON.stringify(o);
  if (c.provedor === 'evolution_go') {
    if (!mensagem || typeof mensagem !== 'object') throw new ErroHttp(400, 'Falta o objeto da mensagem (mensagem) para baixar a mídia na Evolution Go.');
    return { metodo: 'POST', url: `${c.url}/message/downloadmedia`, headers: { ...JSON_HEADERS, apikey: c.token }, corpo: json({ message: mensagem }) };
  }
  if (!id) throw new ErroHttp(400, 'Falta o id da mensagem para baixar a mídia.');
  if (c.provedor === 'evolution') {
    return {
      metodo: 'POST',
      url: `${c.url}/chat/getBase64FromMediaMessage/${encodeURIComponent(c.instancia)}`,
      headers: { ...JSON_HEADERS, apikey: c.token },
      corpo: json({ message: { key: { id: String(id) } }, convertToMp4: false }),
    };
  }
  return {
    metodo: 'POST',
    url: `${c.url}/message/download`,
    headers: { ...JSON_HEADERS, token: c.token },
    corpo: json({ id: String(id), return_base64: true, generate_mp3: tipo === 'audio', return_link: false, download_quoted: false }),
  };
}

/** Resposta de download de cada provedor → { base64Data, mimetype } (base64 puro, sem "data:..."). */
export function lerDownload(j) {
  const d = j && typeof j === 'object' ? j.data ?? j : {};
  let b64 = d.base64Data ?? d.base64 ?? j?.base64Data ?? j?.base64 ?? '';
  let mimetype = d.mimetype ?? d.mimeType ?? j?.mimetype ?? null;
  if (typeof b64 !== 'string') b64 = '';
  const m = b64.match(/^data:([^,]*?);base64,(.*)$/s);
  if (m) {
    b64 = m[2];
    mimetype = mimetype || m[1] || null;
  }
  return { base64Data: b64, mimetype };
}

const LIMITE_MIDIA = 40 * 1024 * 1024; // ~30 MB de arquivo em base64

/** Baixa a mídia pela conexão em uso. Joga ErroHttp com mensagem clara se não der. */
export async function baixarMidiaPelaConexao(c, entrada) {
  const pedido = montarDownload(c, entrada);
  const nome = provedor(c.provedor)?.nome ?? c.provedor;
  let r;
  try {
    r = await pedir(pedido, 60000);
  } catch (e) {
    throw new ErroHttp(502, e?.name === 'TimeoutError' ? `${nome} demorou demais para entregar a mídia.` : `Não consegui acessar ${host(c.url)} para baixar a mídia.`);
  }
  if (!r.ok) throw new ErroHttp(502, `${nome} não entregou a mídia (erro ${r.status}).`);
  if (Number(r.headers.get('content-length') || 0) > LIMITE_MIDIA) throw new ErroHttp(413, 'Arquivo grande demais.');
  const texto = await r.text();
  if (texto.length > LIMITE_MIDIA) throw new ErroHttp(413, 'Arquivo grande demais.');
  let j = null;
  try {
    j = JSON.parse(texto);
  } catch {
    throw new ErroHttp(502, `${nome} respondeu algo que não é JSON ao baixar a mídia.`);
  }
  const out = lerDownload(j);
  if (!out.base64Data) throw new ErroHttp(502, `${nome} respondeu sem o arquivo.`);
  return out;
}

async function pedir({ metodo, url, headers, corpo }, prazoMs) {
  return fetch(url, { method: metodo, headers, body: corpo, signal: AbortSignal.timeout(prazoMs), redirect: 'error' });
}

const host = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return 'o servidor';
  }
};

/** Envia de verdade. Nunca joga exceção: devolve { ok, motivo }. */
export async function enviarPelaConexao(c, numero, texto, opcoes = {}) {
  const tentativas = montarEnvio(c, numero, texto, opcoes);
  for (let i = 0; i < tentativas.length; i++) {
    try {
      const r = await pedir(tentativas[i], 15000);
      if (r.status === 404 && i < tentativas.length - 1) continue;
      if (!r.ok) return { ok: false, motivo: `http_${r.status}` };
      return { ok: true };
    } catch (e) {
      return { ok: false, motivo: e?.name === 'TimeoutError' ? 'tempo_esgotado' : 'falha_rede' };
    }
  }
  return { ok: false, motivo: 'http_404' };
}

/** Pergunta ao provedor se a instância está conectada. Guarda o resultado para a tela. */
export async function verificarConexao(c = conexaoAtual()) {
  if (!c) return { ok: false, conectado: false, mensagem: 'Nenhuma conexão configurada.' };
  const nome = provedor(c.provedor)?.nome ?? c.provedor;
  let resultado;
  try {
    const r = await pedir(montarStatus(c), 10000);
    if (r.status === 401 || r.status === 403) {
      resultado = { ok: false, conectado: false, mensagem: `A ${nome} recusou o token (${r.status}). Confira se é o token da instância.` };
    } else if (r.status === 404) {
      resultado = {
        ok: false,
        conectado: false,
        mensagem: c.provedor === 'evolution' ? `Instância "${c.instancia}" não encontrada (404). Confira o nome.` : `Endereço não encontrado (404). Confira a URL da ${nome}.`,
      };
    } else if (r.status === 503 && c.provedor === 'evolution_go') {
      resultado = { ok: false, conectado: false, mensagem: 'A Evolution Go respondeu 503: a licença pode não estar ativada (entre no Manager em /manager/login).' };
    } else if (!r.ok) {
      resultado = { ok: false, conectado: false, mensagem: `A ${nome} respondeu com erro ${r.status}.` };
    } else {
      const st = lerStatus(c.provedor, await r.json().catch(() => null));
      resultado = st.conectado
        ? { ok: true, conectado: true, numero: st.numero, nome: st.nome, mensagem: 'Conectado' }
        : { ok: true, conectado: false, numero: st.numero, nome: st.nome, mensagem: `A ${nome} respondeu, mas o WhatsApp da instância não está conectado. Leia o QR Code no painel da ${nome}.` };
    }
  } catch (e) {
    resultado = {
      ok: false,
      conectado: false,
      mensagem: e?.name === 'TimeoutError' ? `${host(c.url)} demorou demais para responder.` : `Não consegui acessar ${host(c.url)}. Confira o endereço e se o servidor está no ar.`,
    };
  }
  const registro = { ...resultado, em: agoraIso() };
  gravarAjuste(CHAVE_VERIFICACAO, registro);
  return registro;
}
