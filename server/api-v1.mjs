// API v1: a porta do n8n (IA no WhatsApp). Autentica com token (Authorization: Bearer nt_...)
// e toda ação é feita EM NOME de quem mandou a mensagem, identificado pelo telefone. As regras
// são as mesmas do painel: gestor só mexe no que é dele, só o Diretor passa tarefa para os outros.
import express from 'express';
import { db, agoraIso } from './db.mjs';
import { hashToken, limitador } from './auth.mjs';
import { ErroHttp, normalizarTelefone } from './comum.mjs';
import { pessoaPorTelefone } from './pessoas.mjs';
import { whatsappConfigurado, enviarTexto } from './whatsapp.mjs';
import { conexaoAtual, baixarMidiaPelaConexao } from './conexao-whatsapp.mjs';
import {
  contextoDe,
  listarParaIA,
  verParaIA,
  criarParaIA,
  atualizarParaIA,
  mudarStatusParaIA,
  andamentoParaIA,
} from './nico-acoes.mjs';

// ─── Autenticação por token ─────────────────────────────────────────────────
function exigirToken(req, res, next) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i);
  if (!m) return res.status(401).json({ error: 'Falta o token (Authorization: Bearer nt_...).' });
  const row = db.prepare('SELECT id, last_used_at FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL').get(hashToken(m[1]));
  if (!row) return res.status(401).json({ error: 'Token inválido ou revogado.' });
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60 * 1000) {
    db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(agoraIso(), row.id);
  }
  req.tokenId = row.id;
  next();
}

/** Quem está falando no WhatsApp. Número fora da equipe não faz nada. */
function autor(req) {
  const tel = req.body?.telefone ?? req.query?.telefone;
  if (!normalizarTelefone(tel)) throw new ErroHttp(400, 'Informe o telefone de quem está falando.');
  const p = pessoaPorTelefone(tel);
  if (!p) throw new ErroHttp(403, 'Esse número não está cadastrado na equipe do to-do.', { cadastrado: false });
  return { id: p.id, name: p.name, role: p.role, phone: p.phone };
}

export function rotasApiV1() {
  const r = express.Router();
  r.use(limitador({ janelaMs: 60 * 1000, maximo: 300, chave: (req) => `api:${req.ip}` }));
  r.use(exigirToken);

  /** Tudo o que a IA precisa saber antes de responder: quem fala, a equipe, a data e o placar. */
  r.get('/contexto', (req, res) => res.json(contextoDe(pessoaPorTelefone(req.query.telefone))));

  r.get('/tarefas', (req, res) => {
    const q = req.query;
    res.json(listarParaIA(autor(req), { filtro: q.filtro, responsavel: q.responsavel, cliente: q.cliente }));
  });

  r.get('/tarefas/:ref', (req, res) => res.json(verParaIA(autor(req), req.params.ref)));

  r.post('/tarefas', (req, res) => res.status(201).json(criarParaIA(autor(req), req.body || {})));

  r.patch('/tarefas/:ref', (req, res) => res.json(atualizarParaIA(autor(req), req.params.ref, req.body || {})));

  r.post('/tarefas/:ref/status', (req, res) => res.json(mudarStatusParaIA(autor(req), req.params.ref, req.body?.status)));

  r.post('/tarefas/:ref/andamento', (req, res) =>
    res.status(201).json(andamentoParaIA(autor(req), req.params.ref, req.body || {})),
  );

  // ─── WhatsApp pelo to-do ──────────────────────────────────────────────
  // O n8n responde e baixa mídia por aqui: quem conhece o provedor (Evolution Go, UAZAPI,
  // Evolution API) e o token é só o to-do. Só fala com quem é da equipe.

  /** Responde quem escreveu. O número é o da conversa, conferido contra a equipe. */
  r.post('/whatsapp/enviar', async (req, res) => {
    autor(req);
    const texto = String(req.body?.texto ?? '').trim();
    if (!texto) throw new ErroHttp(400, 'Informe o texto.');
    if (texto.length > 4096) throw new ErroHttp(400, 'Texto grande demais (máximo 4096 caracteres).');
    if (!whatsappConfigurado()) throw new ErroHttp(503, 'WhatsApp não conectado no to-do (Ajustes → WhatsApp).');
    const atrasoMs = Math.min(5000, Math.max(0, Number(req.body?.atraso_ms) || 0));
    const numero = normalizarTelefone(req.body.telefone);
    const r2 = await enviarTexto(numero, texto, { atrasoMs });
    if (!r2.ok) throw new ErroHttp(502, `O WhatsApp não aceitou o envio (${r2.motivo}).`);
    res.json({ ok: true });
  });

  /** Baixa áudio, imagem ou PDF que a pessoa mandou. Devolve { base64Data, mimetype }. */
  r.post('/whatsapp/midia', async (req, res) => {
    autor(req);
    const c = conexaoAtual();
    if (!c) throw new ErroHttp(503, 'WhatsApp não conectado no to-do (Ajustes → WhatsApp).');
    const b = req.body || {};
    const tipo = ['audio', 'imagem', 'documento'].includes(b.tipo) ? b.tipo : null;
    const id = b.id ? String(b.id).slice(0, 200) : null;
    let mensagem = b.mensagem && typeof b.mensagem === 'object' && !Array.isArray(b.mensagem) ? b.mensagem : null;
    if (mensagem) {
      // Só o que importa para baixar (e nada de base64 que já tenha vindo no webhook)
      const so = {};
      for (const k of ['audioMessage', 'imageMessage', 'documentMessage', 'videoMessage', 'stickerMessage']) {
        if (mensagem[k] && typeof mensagem[k] === 'object') so[k] = mensagem[k];
      }
      mensagem = Object.keys(so).length ? so : null;
    }
    res.json(await baixarMidiaPelaConexao(c, { id, tipo, mensagem }));
  });

  return r;
}
