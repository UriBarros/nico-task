// Mensagens que chegam do WhatsApp para o Nico, direto no to-do (sem n8n).
// O provedor (Evolution Go, UAZAPI ou Evolution API) chama POST /api/webhook/whatsapp/<segredo>.
// Só quem é da equipe (telefone cadastrado em Equipe) recebe resposta. Mensagens seguidas em
// poucos segundos são juntadas e recebem uma resposta só.
import crypto from 'node:crypto';
import express from 'express';
import { lerAjuste, gravarAjuste } from './db.mjs';
import { pessoaPorTelefone } from './pessoas.mjs';
import { conexaoAtual, baixarMidiaPelaConexao } from './conexao-whatsapp.mjs';
import { enfileirarResposta } from './whatsapp.mjs';
import { conversar, nicoConfigurado } from './nico.mjs';

// ─── Leitura do webhook (os três provedores num formato só) ─────────────────
const limparJid = (jid) => (typeof jid === 'string' ? jid.trim().replace(/:\d+(?=@)/, '') : '');
const ehPessoa = (jid) => /@s\.whatsapp\.net$/.test(jid);
// Prefere o JID com número de telefone; @lid só se não tiver outro
function melhorJid(...jids) {
  const lista = jids.map(limparJid).filter(Boolean);
  return lista.find(ehPessoa) || lista[0] || null;
}

// Mensagem no formato do próprio WhatsApp (Evolution Go e Evolution API usam este)
function lerMensagemWa(original) {
  let m = original && typeof original === 'object' ? original : {};
  for (let i = 0; i < 3; i++) {
    const dentro =
      (m.ephemeralMessage && m.ephemeralMessage.message) ||
      (m.viewOnceMessage && m.viewOnceMessage.message) ||
      (m.viewOnceMessageV2 && m.viewOnceMessageV2.message) ||
      (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message);
    if (!dentro) break;
    m = dentro;
  }
  const ext = m.extendedTextMessage || {};
  const img = m.imageMessage;
  const aud = m.audioMessage;
  const doc = m.documentMessage;
  const vid = m.videoMessage;
  const texto = String(m.conversation || ext.text || (img && img.caption) || (doc && doc.caption) || (vid && vid.caption) || '').trim();

  let tipo = '';
  let mimetype = null;
  let nomeArquivo = null;
  if (aud) {
    tipo = 'audio';
    mimetype = aud.mimetype || null;
  } else if (img) {
    tipo = 'imagem';
    mimetype = img.mimetype || null;
  } else if (doc) {
    mimetype = doc.mimetype || null;
    nomeArquivo = doc.fileName || doc.title || null;
    const ehPdf = String(mimetype || '').includes('pdf') || /\.pdf$/i.test(String(nomeArquivo || ''));
    tipo = ehPdf ? 'documento' : texto ? 'texto' : '';
  } else if (texto) {
    tipo = 'texto';
  }

  const ctx = ext.contextInfo || (img && img.contextInfo) || (doc && doc.contextInfo) || (aud && aud.contextInfo) || {};
  const qm = ctx.quotedMessage || {};
  const citada =
    qm.conversation ||
    (qm.extendedTextMessage && qm.extendedTextMessage.text) ||
    (qm.imageMessage && qm.imageMessage.caption) ||
    (qm.documentMessage && qm.documentMessage.caption) ||
    null;

  // O que o to-do precisa para baixar a mídia na Evolution Go (sem base64/miniatura: pedido leve)
  let midia = null;
  for (const k of ['audioMessage', 'imageMessage', 'documentMessage']) {
    if (m[k] && typeof m[k] === 'object') {
      const copia = Object.assign({}, m[k]);
      delete copia.JPEGThumbnail;
      delete copia.jpegThumbnail;
      midia = midia || {};
      midia[k] = copia;
    }
  }
  return { texto, tipo, mimetype, nomeArquivo, citada, midia };
}


/** Lê o corpo do webhook de qualquer provedor. Formato desconhecido volta com provedor ''. */
export function lerWebhook(body) {
  body = body && typeof body === 'object' ? body : {};
  let r = null;

  if (/^message$/i.test(String(body.event || '')) && body.data && body.data.Info) {
    // ── Evolution Go: { event: "Message", data: { Info, Message }, instanceName, ... }
    const info = body.data.Info;
    const wa = lerMensagemWa(body.data.Message);
    const chat = limparJid(info.Chat);
    const fromMe = info.IsFromMe === true;
    const q = body.data.quoted && body.data.quoted.quotedMessage;
    r = {
      provedor: 'evolution_go',
      telefone: fromMe ? melhorJid(info.Chat) : melhorJid(info.Sender, info.SenderAlt, info.Chat),
      pushname: info.PushName || null,
      messageid: info.ID || null,
      fromMe,
      isGroup: info.IsGroup === true || chat.endsWith('@g.us'),
      messageType: Object.keys(body.data.Message || {}).find((k) => /Message$|^conversation$/.test(k)) || null,
      mensagem: wa.texto,
      tipo: wa.tipo,
      mimetype: wa.mimetype,
      nomeArquivo: wa.nomeArquivo,
      citada: wa.citada || (q && (q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text))) || null,
      midia: wa.midia,
    };
  } else if (/^messages[._]upsert$/i.test(String(body.event || '')) && body.data && body.data.key) {
    // ── Evolution API (v2): { event: "messages.upsert", data: { key, message, pushName } }
    const d = body.data;
    const key = d.key;
    const wa = lerMensagemWa(d.message);
    r = {
      provedor: 'evolution',
      telefone: melhorJid(key.remoteJid, key.remoteJidAlt, key.senderPn, d.senderPn),
      pushname: d.pushName || null,
      messageid: key.id || null,
      fromMe: key.fromMe === true,
      isGroup: limparJid(key.remoteJid).endsWith('@g.us'),
      messageType: d.messageType || null,
      mensagem: wa.texto,
      tipo: wa.tipo,
      mimetype: wa.mimetype,
      nomeArquivo: wa.nomeArquivo,
      citada: wa.citada,
      midia: null,
    };
  } else if (body.message && typeof body.message === 'object') {
    // ── UAZAPI: { message: {...}, chat: {...}, token, BaseUrl }
    const message = body.message;
    const chat = body.chat || {};
    const fromMe = Boolean(message.fromMe || message.wasSentByApi);
    const telefone = fromMe
      ? melhorJid(message.chatid, chat.wa_chatid)
      : melhorJid(message.sender, message.sender_pn, message.sender_lid, chat.wa_chatid);
    const chatid = String(message.chatid || chat.wa_chatid || '');

    const conteudo = message.content && typeof message.content === 'object' ? message.content : {};
    let texto = typeof message.text === 'string' ? message.text : '';
    if (!texto && typeof message.content === 'string') texto = message.content;
    texto = texto.trim();

    const tipoBruto = String(message.messageType || '').toLowerCase();
    const mimetype = conteudo.mimetype || message.mimetype || null;
    const nomeArquivo = conteudo.fileName || conteudo.title || null;
    let tipo = '';
    if (['conversation', 'extendedtextmessage'].includes(tipoBruto)) {
      tipo = texto ? 'texto' : '';
    } else if (['audiomessage', 'pttmessage'].includes(tipoBruto)) {
      tipo = 'audio';
    } else if (tipoBruto === 'imagemessage') {
      tipo = 'imagem';
    } else if (['documentmessage', 'documentwithcaptionmessage'].includes(tipoBruto)) {
      const ehPdf = String(mimetype || '').includes('pdf') || /\.pdf$/i.test(String(nomeArquivo || ''));
      tipo = ehPdf ? 'documento' : texto ? 'texto' : '';
    } else if (texto && !['reactionmessage', 'stickermessage', 'protocolmessage', 'pollupdatemessage'].includes(tipoBruto)) {
      tipo = 'texto';
    }

    const qm = (conteudo.contextInfo && conteudo.contextInfo.quotedMessage) || {};
    r = {
      provedor: 'uazapi',
      telefone,
      pushname: message.senderName || null,
      messageid: message.messageid || null,
      fromMe,
      isGroup: Boolean(message.isGroup === true || chat.wa_isGroup === true || chatid.endsWith('@g.us') || String(telefone || '').endsWith('@g.us')),
      messageType: message.messageType || null,
      mensagem: texto,
      tipo,
      mimetype,
      nomeArquivo,
      citada:
        qm.conversation ||
        (qm.extendedTextMessage && qm.extendedTextMessage.text) ||
        (qm.imageMessage && qm.imageMessage.caption) ||
        (qm.documentMessage && qm.documentMessage.caption) ||
        null,
      midia: null,
    };
  }

  // Formato desconhecido (status da conexão, presença, etc.): o filtro seguinte descarta
  if (!r) {
    r = { provedor: '', telefone: null, pushname: null, messageid: null, fromMe: false, isGroup: false, messageType: null, mensagem: '', tipo: '', mimetype: null, nomeArquivo: null, citada: null, midia: null };
  }

  r.telefone_limpo = r.telefone ? r.telefone.replace(/@.*$/, '') : null;
  r.telefone_limpo = r.telefone ? r.telefone.replace(/@.*$/, '') : null;
  return r;
}

// ─── Endereço secreto do webhook ─────────────────────────────────────────────
const CHAVE_SEGREDO = 'nico_webhook';

export function segredoDoWebhook() {
  const salvo = lerAjuste(CHAVE_SEGREDO, null);
  if (salvo?.segredo) return salvo.segredo;
  return novoSegredoDoWebhook();
}

/** Troca o endereço: o antigo para de funcionar na hora. */
export function novoSegredoDoWebhook() {
  const segredo = crypto.randomBytes(24).toString('base64url');
  gravarAjuste(CHAVE_SEGREDO, { segredo });
  return segredo;
}

function segredoConfere(recebido) {
  const certo = Buffer.from(segredoDoWebhook());
  const veio = Buffer.from(String(recebido || ''));
  return veio.length === certo.length && crypto.timingSafeEqual(veio, certo);
}

// ─── Juntar mensagens seguidas e responder ───────────────────────────────────
const ESPERA_MS = () => Number(process.env.NICO_ESPERA_MS ?? 8000);
const LIMITE_IMAGEM = 5 * 1024 * 1024; // a Anthropic aceita até 5 MB por imagem
const LIMITE_PDF = 20 * 1024 * 1024;
const IMAGENS = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

const vistas = new Set(); // ids já recebidos (o provedor às vezes manda o mesmo evento duas vezes)
const esperando = new Map(); // user_id -> { pessoa, itens, timer }
let pendentes = Promise.resolve();

let baixar = (entrada) => {
  const c = conexaoAtual();
  if (!c) throw new Error('WhatsApp não conectado');
  return baixarMidiaPelaConexao(c, entrada);
};
/** Nos testes: troca o download de mídia por um falso (null volta ao normal). */
export function usarDownloadDeTeste(fn) {
  baixar =
    fn ||
    ((entrada) => {
      const c = conexaoAtual();
      if (!c) throw new Error('WhatsApp não conectado');
      return baixarMidiaPelaConexao(c, entrada);
    });
}

/** Espera o Nico terminar tudo o que já chegou (usado nos testes). */
export async function nicoOcioso() {
  while (esperando.size) await new Promise((ok) => setTimeout(ok, 5));
  await pendentes;
}

/**
 * Recebe um webhook. Devolve o que foi feito: 'ignorada' (fora do filtro), 'fora_da_equipe',
 * 'nico_desligado', 'repetida' ou 'recebida'.
 */
export function receberWebhook(body) {
  const r = lerWebhook(body);
  if (!r.provedor || r.fromMe || r.isGroup || !r.tipo || !r.telefone) return 'ignorada';
  const pessoa = pessoaPorTelefone(r.telefone_limpo);
  if (!pessoa || !pessoa.active) return 'fora_da_equipe';
  if (!nicoConfigurado()) return 'nico_desligado';
  if (r.messageid) {
    if (vistas.has(r.messageid)) return 'repetida';
    vistas.add(r.messageid);
    if (vistas.size > 1000) vistas.delete(vistas.values().next().value);
  }
  const fila = esperando.get(pessoa.id) || { pessoa, itens: [], timer: null };
  fila.itens.push(r);
  clearTimeout(fila.timer);
  fila.timer = setTimeout(() => {
    esperando.delete(pessoa.id);
    pendentes = pendentes.then(() => atender(fila.pessoa, fila.itens)).catch(() => {});
  }, ESPERA_MS());
  esperando.set(pessoa.id, fila);
  return 'recebida';
}

const mimeLimpo = (m) => String(m || '').split(';')[0].trim().toLowerCase();

async function blocoDeMidia(r) {
  try {
    const { base64Data, mimetype } = await baixar({ id: r.messageid, tipo: r.tipo, mensagem: r.midia });
    const tamanho = Math.floor((base64Data.length * 3) / 4);
    const mime = mimeLimpo(mimetype || r.mimetype);
    if (r.tipo === 'imagem') {
      if (!IMAGENS.includes(mime) || tamanho > LIMITE_IMAGEM) return null;
      return { type: 'image', source: { type: 'base64', media_type: mime, data: base64Data } };
    }
    if (tamanho > LIMITE_PDF) return null;
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64Data } };
  } catch (e) {
    console.warn('[nico] não consegui baixar a mídia:', e?.message || e);
    return null;
  }
}

/** Junta as mensagens seguidas numa só: blocos de mídia + um texto com tudo o que a pessoa disse. */
async function montarMensagem(itens) {
  const midias = [];
  const linhas = [];
  for (const r of itens) {
    const legenda = r.mensagem ? `\nLegenda: ${r.mensagem}` : '';
    let linha;
    if (r.tipo === 'audio') {
      linha = '[Mandou um áudio. Você ainda não ouve áudios: peça, com gentileza, para a pessoa escrever.]';
    } else if (r.tipo === 'imagem') {
      const b = await blocoDeMidia(r);
      if (b) midias.push(b);
      linha = (b ? '[Mandou uma imagem (acima).]' : '[Mandou uma imagem que não consegui abrir.]') + legenda;
    } else if (r.tipo === 'documento') {
      const b = await blocoDeMidia(r);
      if (b) midias.push(b);
      const nome = r.nomeArquivo ? ` ${r.nomeArquivo}` : '';
      linha = (b ? `[Mandou o PDF${nome} (acima).]` : `[Mandou o PDF${nome}, mas não consegui abrir.]`) + legenda;
    } else {
      linha = r.mensagem;
    }
    if (r.citada) linha = `(respondendo à mensagem: "${String(r.citada).slice(0, 500)}")\n${linha}`;
    linhas.push(linha);
  }
  const texto = linhas.join('\n');
  return { conteudo: [...midias, { type: 'text', text: texto }], textoGuardado: texto };
}

/** Quebra a resposta em mensagens curtas: cada bloco separado por linha em branco vira uma mensagem. */
export function dividirResposta(texto) {
  return String(texto || '')
    .replace(/\r\n/g, '\n')
    .replace(/\*\*(.+?)\*\*/g, '*$1*') // **negrito** -> *negrito* (WhatsApp)
    .replace(/^#{1,6}\s+/gm, '') // tira títulos markdown, mantém "#12"
    .split(/\n\s*\n/)
    .map((m) => m.trim())
    .filter(Boolean);
}

async function atender(pessoa, itens) {
  try {
    const { conteudo, textoGuardado } = await montarMensagem(itens);
    const { texto } = await conversar(pessoa, { conteudo, textoGuardado, canal: 'whatsapp' });
    for (const parte of dividirResposta(texto)) enfileirarResposta(pessoa.phone, parte, { atrasoMs: 2000 });
  } catch (e) {
    console.warn('[nico] não consegui responder no WhatsApp:', e?.message || e);
    enfileirarResposta(pessoa.phone, 'Tive um probleminha para responder agora. Pode mandar de novo daqui a pouco?', { atrasoMs: 1000 });
  }
}

// ─── Rota do webhook ─────────────────────────────────────────────────────────
/** Montada ANTES do leitor de JSON geral (o webhook pode trazer mídia em base64). */
export function rotaWebhookWhatsapp() {
  const r = express.Router();
  r.post('/:segredo', express.json({ limit: '30mb' }), (req, res) => {
    if (!segredoConfere(req.params.segredo)) return res.status(404).json({ error: 'Rota não encontrada.' });
    let resultado = 'ignorada';
    try {
      resultado = receberWebhook(req.body);
    } catch (e) {
      console.warn('[nico] webhook:', e?.message || e);
    }
    res.json({ ok: true, resultado });
  });
  return r;
}
