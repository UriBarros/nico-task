import crypto from 'node:crypto';
import { db, agoraIso, novoId } from './db.mjs';

export const COOKIE_SESSAO = 'nico_sessao';
const VALIDADE_SESSAO_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias, no máximo
// Sessão parada (sem uso) cai antes: um aparelho esquecido logado não fica aberto o mês inteiro.
const SESSAO_PARADA_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias sem usar

// ─── Senhas ─────────────────────────────────────────────────────────────────
export function hashSenha(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  const derivada = crypto.scryptSync(String(senha), sal, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${sal}$${derivada}`;
}

export function conferirSenha(senha, guardada) {
  const partes = String(guardada || '').split('$');
  if (partes.length !== 3 || partes[0] !== 'scrypt') return false;
  const esperada = Buffer.from(partes[2], 'hex');
  const real = crypto.scryptSync(String(senha), partes[1], esperada.length, { N: 16384, r: 8, p: 1 });
  return esperada.length === real.length && crypto.timingSafeEqual(esperada, real);
}

/** Devolve a mensagem de erro, ou null se a senha serve. */
export function problemaNaSenha(senha) {
  const s = String(senha || '');
  if (s.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (s.length > 72) return 'A senha pode ter no máximo 72 caracteres.';
  if (!/[a-zA-Z]/.test(s) || !/\d/.test(s)) return 'A senha precisa ter pelo menos uma letra e um número.';
  return null;
}

export function emailValido(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// ─── Cookies e sessão ───────────────────────────────────────────────────────
function lerCookies(req) {
  const out = {};
  for (const parte of String(req.headers.cookie || '').split(';')) {
    const i = parte.indexOf('=');
    if (i === -1) continue;
    const k = parte.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(parte.slice(i + 1).trim());
    } catch {
      /* cookie malformado: ignora */
    }
  }
  return out;
}

export function ehHttps(req) {
  return Boolean(req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https'));
}

function gravarCookie(req, res, valor, maxAgeSeg) {
  const partes = [`${COOKIE_SESSAO}=${encodeURIComponent(valor)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeg}`];
  if (ehHttps(req)) partes.push('Secure');
  res.setHeader('Set-Cookie', partes.join('; '));
}

export function abrirSessao(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const agora = new Date();
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, ip, user_agent, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    novoId(),
    userId,
    hashToken(token),
    String(req.ip || '').slice(0, 64),
    String(req.headers['user-agent'] || '').slice(0, 300),
    agora.toISOString(),
    new Date(agora.getTime() + VALIDADE_SESSAO_MS).toISOString(),
    agora.toISOString(),
  );
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(agora.toISOString());
  gravarCookie(req, res, token, Math.floor(VALIDADE_SESSAO_MS / 1000));
}

export function fecharSessao(req, res) {
  const token = lerCookies(req)[COOKIE_SESSAO];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  gravarCookie(req, res, '', 0);
}

/** Pessoa dona da sessão do pedido, ou null. */
export function pessoaDaSessao(req) {
  const token = lerCookies(req)[COOKIE_SESSAO];
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.id, u.name, u.email, u.role, u.phone, u.active
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(hashToken(token));
  if (!row || !row.active || row.expires_at < agoraIso()) return null;
  if (Date.now() - Date.parse(row.last_seen_at) > SESSAO_PARADA_MS) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  // Atualiza o "visto por último" no máximo a cada 5 minutos
  if (Date.now() - Date.parse(row.last_seen_at) > 5 * 60 * 1000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(agoraIso(), row.session_id);
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role, phone: row.phone, sessionId: row.session_id };
}

/** Derruba todas as sessões de uma pessoa (troca de senha, desativação). */
export function derrubarSessoes(userId, menosEsta = null) {
  if (menosEsta) db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(userId, menosEsta);
  else db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

// ─── Middlewares ────────────────────────────────────────────────────────────
export function exigirLogin(req, res, next) {
  const pessoa = pessoaDaSessao(req);
  if (!pessoa) return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' });
  req.pessoa = pessoa;
  next();
}

export function exigirCeo(req, res, next) {
  if (req.pessoa?.role !== 'ceo') return res.status(403).json({ error: 'Só o Diretor pode fazer isso.' });
  next();
}

function origemPermitida(origem, req) {
  if (!origem) return true;
  try {
    const u = new URL(origem);
    if (u.host.toLowerCase() === String(req.headers.host || '').toLowerCase()) return true;
    const appUrl = String(process.env.APP_URL || '').trim();
    if (appUrl && new URL(appUrl).origin === u.origin) return true;
    return false;
  } catch {
    return false;
  }
}

/** Trava contra CSRF: escrita só vem da própria origem do painel. */
export function travaDeOrigem(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!origemPermitida(req.headers.origin, req)) {
    return res.status(403).json({ error: 'Origem não permitida.' });
  }
  next();
}

export function cabecalhosDeSeguranca(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  // Sistema interno: fora do Google e de qualquer buscador
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (ehHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "img-src 'self' data:",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "script-src 'self'",
      "connect-src 'self'",
    ].join('; '),
  );
  next();
}

// ─── Limite de tentativas ───────────────────────────────────────────────────
export function limitador({ janelaMs, maximo, chave }) {
  const baldes = new Map();
  return (req, res, next) => {
    const k = chave(req);
    const agora = Date.now();
    let b = baldes.get(k);
    if (!b || b.inicio + janelaMs < agora) {
      b = { inicio: agora, n: 0 };
      baldes.set(k, b);
    }
    b.n++;
    if (baldes.size > 5000) {
      for (const [kk, bb] of baldes) if (bb.inicio + janelaMs < agora) baldes.delete(kk);
    }
    if (b.n > maximo) {
      const seg = Math.ceil((b.inicio + janelaMs - agora) / 1000);
      res.setHeader('Retry-After', String(seg));
      return res.status(429).json({ error: `Muitas tentativas. Aguarde ${seg}s e tente de novo.` });
    }
    next();
  };
}
