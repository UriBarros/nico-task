// Google Agenda: cada pessoa conecta a própria conta e as demandas dela com prazo viram eventos
// de dia inteiro na agenda (sentido único: to-do → Google). Credenciais do app no .env:
// GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (Google Cloud → APIs e serviços → Credenciais).
// O refresh token de cada pessoa fica cifrado no banco (segredos.mjs) e nunca vai ao navegador.
import crypto from 'node:crypto';
import { db, agoraIso } from './db.mjs';
import { cifrar, decifrar } from './segredos.mjs';
import { eventos, ErroHttp } from './comum.mjs';
import { FUSO, hoje, somarDias } from './datas.mjs';

const ESCOPOS = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];
const URL_AUTORIZACAO = 'https://accounts.google.com/o/oauth2/v2/auth';
const URL_TOKEN = 'https://oauth2.googleapis.com/token';
const URL_REVOGAR = 'https://oauth2.googleapis.com/revoke';
const URL_AGENDA = 'https://www.googleapis.com/calendar/v3';
const ROTULO_PRIORIDADE = { low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente' };

const clienteId = () => process.env.GOOGLE_CLIENT_ID || '';
const clienteSegredo = () => process.env.GOOGLE_CLIENT_SECRET || '';
const urlDoApp = () => (process.env.APP_URL || 'http://localhost:5176').replace(/\/+$/, '');

export const googleConfigurado = () => Boolean(clienteId() && clienteSegredo());

/** Endereço de volta cadastrado no Google Cloud ("URIs de redirecionamento autorizados"). */
export const urlDeRetorno = () => process.env.GOOGLE_REDIRECT_URI || `${urlDoApp()}/api/google/callback`;

// ─── Conta conectada ────────────────────────────────────────────────────────
const contaDe = (userId) => db.prepare('SELECT * FROM google_accounts WHERE user_id = ?').get(userId);

export function estadoGoogle(userId) {
  const c = contaDe(userId);
  return {
    configurado: googleConfigurado(),
    conectado: Boolean(c),
    email: c?.email ?? null,
    conectadoEm: c?.connected_at ?? null,
    erro: c?.last_error ?? null,
    urlDeRetorno: urlDeRetorno(),
  };
}

/** Quem da equipe já conectou (para o Diretor ver em Equipe). */
export function conectadosAoGoogle() {
  return new Set(db.prepare('SELECT user_id FROM google_accounts').all().map((r) => r.user_id));
}

// ─── OAuth ──────────────────────────────────────────────────────────────────
// state → { userId, expira }: identifica quem pediu a conexão quando o Google devolve.
const pedidos = new Map();

export function urlDeAutorizacao(userId) {
  if (!googleConfigurado()) throw new ErroHttp(400, 'Google Agenda não configurado no servidor.');
  const agora = Date.now();
  for (const [k, v] of pedidos) if (v.expira < agora) pedidos.delete(k);
  const state = crypto.randomBytes(24).toString('base64url');
  pedidos.set(state, { userId, expira: agora + 10 * 60 * 1000 });
  const q = new URLSearchParams({
    client_id: clienteId(),
    redirect_uri: urlDeRetorno(),
    response_type: 'code',
    scope: ESCOPOS.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${URL_AUTORIZACAO}?${q}`;
}

function emailDoIdToken(idToken) {
  try {
    const corpo = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return typeof corpo.email === 'string' ? corpo.email : null;
  } catch {
    return null;
  }
}

/** Troca o código do Google pelos tokens e salva a conta. Devolve o userId do state. */
export async function concluirConexao({ code, state }) {
  const pedido = state ? pedidos.get(state) : null;
  if (!pedido || pedido.expira < Date.now()) throw new ErroHttp(400, 'Pedido de conexão expirado. Tente de novo.');
  pedidos.delete(state);
  if (!code) throw new ErroHttp(400, 'O Google não devolveu a autorização.');
  const r = await fetch(URL_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code),
      client_id: clienteId(),
      client_secret: clienteSegredo(),
      redirect_uri: urlDeRetorno(),
      grant_type: 'authorization_code',
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroHttp(502, `O Google recusou a conexão (${j.error || r.status}).`);
  if (!j.refresh_token) throw new ErroHttp(502, 'O Google não mandou o acesso permanente. Remova o app em myaccount.google.com/permissions e conecte de novo.');
  const email = emailDoIdToken(j.id_token);
  db.prepare(
    `INSERT INTO google_accounts (user_id, email, refresh_token, connected_at, last_error) VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, refresh_token = excluded.refresh_token,
       connected_at = excluded.connected_at, last_error = NULL`,
  ).run(pedido.userId, email, cifrar(j.refresh_token), agoraIso());
  acessos.set(pedido.userId, { token: j.access_token, expira: Date.now() + (Number(j.expires_in) || 3000) * 1000 - 60_000 });
  return pedido.userId;
}

export async function desconectar(userId) {
  const c = contaDe(userId);
  if (!c) return;
  const token = decifrar(c.refresh_token);
  db.prepare('DELETE FROM google_accounts WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM google_events WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM google_visit_events WHERE user_id = ?').run(userId);
  acessos.delete(userId);
  if (token) {
    await fetch(`${URL_REVOGAR}?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
  }
}

// ─── Chamadas à agenda ──────────────────────────────────────────────────────
const acessos = new Map(); // userId → { token, expira }

async function tokenDeAcesso(userId) {
  const cache = acessos.get(userId);
  if (cache && cache.expira > Date.now()) return cache.token;
  const c = contaDe(userId);
  const refresh = c && decifrar(c.refresh_token);
  if (!refresh) return null;
  const r = await fetch(URL_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: refresh, client_id: clienteId(), client_secret: clienteSegredo(), grant_type: 'refresh_token' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    // invalid_grant: a pessoa removeu o acesso no Google ou a senha mudou. Precisa conectar de novo.
    registrarErro(userId, j.error === 'invalid_grant' ? 'O Google cancelou o acesso. Conecte a agenda de novo.' : `Erro ao renovar acesso (${j.error || r.status}).`);
    return null;
  }
  acessos.set(userId, { token: j.access_token, expira: Date.now() + (Number(j.expires_in) || 3000) * 1000 - 60_000 });
  return j.access_token;
}

function registrarErro(userId, msg) {
  db.prepare('UPDATE google_accounts SET last_error = ? WHERE user_id = ?').run(msg, userId);
}

async function agenda(userId, metodo, caminho, corpo) {
  const token = await tokenDeAcesso(userId);
  if (!token) return { ok: false, status: 401 };
  const calendario = encodeURIComponent(contaDe(userId)?.calendar_id || 'primary');
  const r = await fetch(`${URL_AGENDA}/calendars/${calendario}/events${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 404 && r.status !== 410) registrarErro(userId, `A agenda recusou (${j.error?.message || r.status}).`);
  else if (r.ok) db.prepare('UPDATE google_accounts SET last_error = NULL WHERE user_id = ? AND last_error IS NOT NULL').run(userId);
  return { ok: r.ok, status: r.status, json: j };
}

/** Evento de dia inteiro no prazo da demanda. Concluída fica marcada com ✔. */
export function eventoDaTarefa(t) {
  const linhas = [];
  if (t.notes) linhas.push(String(t.notes).slice(0, 2000), '');
  if (ROTULO_PRIORIDADE[t.priority]) linhas.push(`Prioridade: ${ROTULO_PRIORIDADE[t.priority]}`);
  linhas.push(`Código: #${t.seq}`, `Abrir no to-do: ${urlDoApp()}/tarefas`);
  return {
    summary: `${t.status === 'done' ? '✔ ' : ''}#${t.seq} ${t.title}`,
    description: linhas.join('\n'),
    start: { date: t.due_date },
    end: { date: somarDias(t.due_date, 1) },
    transparency: 'transparent',
    extendedProperties: { private: { todoTaskId: t.id } },
  };
}

// ─── Sincronização ──────────────────────────────────────────────────────────
const tarefaPorId = (id) =>
  db.prepare('SELECT id, seq, title, notes, status, priority, due_date, assignee_id, parent_task_id FROM tasks WHERE id = ?').get(id);
const vinculoDe = (taskId) => db.prepare('SELECT * FROM google_events WHERE task_id = ?').get(taskId);

async function apagarEvento(vinculo) {
  await agenda(vinculo.user_id, 'DELETE', `/${encodeURIComponent(vinculo.event_id)}`);
  db.prepare('DELETE FROM google_events WHERE task_id = ?').run(vinculo.task_id);
}

/** Deixa a agenda igual à tarefa: cria, atualiza, move de pessoa ou apaga o evento. */
export async function sincronizarTarefa(taskId) {
  const t = tarefaPorId(taskId);
  const vinculo = vinculoDe(taskId);
  const deveTer = Boolean(t && !t.parent_task_id && t.due_date && contaDe(t.assignee_id));
  if (vinculo && (!deveTer || vinculo.user_id !== t.assignee_id)) await apagarEvento(vinculo);
  if (!deveTer) return 'sem_evento';
  const atual = vinculoDe(taskId);
  const corpo = eventoDaTarefa(t);
  if (atual) {
    const r = await agenda(t.assignee_id, 'PATCH', `/${encodeURIComponent(atual.event_id)}`, corpo);
    if (r.ok) {
      db.prepare('UPDATE google_events SET synced_at = ? WHERE task_id = ?').run(agoraIso(), taskId);
      return 'atualizado';
    }
    if (r.status !== 404 && r.status !== 410) return 'erro';
    db.prepare('DELETE FROM google_events WHERE task_id = ?').run(taskId); // apagado na agenda: cria de novo
  }
  const r = await agenda(t.assignee_id, 'POST', '', corpo);
  if (!r.ok || !r.json?.id) return 'erro';
  db.prepare('INSERT OR REPLACE INTO google_events (task_id, user_id, event_id, synced_at) VALUES (?, ?, ?, ?)').run(
    taskId,
    t.assignee_id,
    r.json.id,
    agoraIso(),
  );
  return 'criado';
}

// ─── Visitas ────────────────────────────────────────────────────────────────
// Visita vira evento com hora no turno (manhã 8h–12h, tarde 13h–18h, noite 18h–22h).
export const HORARIO_DO_TURNO = { manha: ['08:00', '12:00'], tarde: ['13:00', '18:00'], noite: ['18:00', '22:00'] };
const NOME_TURNO = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };

export function eventoDaVisita(v) {
  const [ini, fim] = HORARIO_DO_TURNO[v.shift] || HORARIO_DO_TURNO.manha;
  const marca = v.status === 'done' ? '✔ ' : v.status === 'missed' ? '✖ ' : '';
  const linhas = [];
  if (v.notes) linhas.push(String(v.notes).slice(0, 1000), '');
  linhas.push(`Turno: ${NOME_TURNO[v.shift] || v.shift}`);
  if (v.status === 'missed') linhas.push('Situação: não aconteceu');
  linhas.push(`Abrir no to-do: ${urlDoApp()}/visitas`);
  return {
    summary: `${marca}Visita: ${v.client_name || 'cliente'}`,
    description: linhas.join('\n'),
    start: { dateTime: `${v.day}T${ini}:00`, timeZone: FUSO },
    end: { dateTime: `${v.day}T${fim}:00`, timeZone: FUSO },
    extendedProperties: { private: { todoVisitId: v.id } },
  };
}

const visitaPorId = (id) =>
  db
    .prepare('SELECT v.id, v.user_id, v.day, v.shift, v.notes, v.status, c.name AS client_name FROM visits v LEFT JOIN clients c ON c.id = v.client_id WHERE v.id = ?')
    .get(id);
const vinculoDaVisita = (id) => db.prepare('SELECT * FROM google_visit_events WHERE visit_id = ?').get(id);

async function apagarEventoDaVisita(vinculo) {
  await agenda(vinculo.user_id, 'DELETE', `/${encodeURIComponent(vinculo.event_id)}`);
  db.prepare('DELETE FROM google_visit_events WHERE visit_id = ?').run(vinculo.visit_id);
}

/** Deixa a agenda igual à visita: cria, atualiza, passa para outra pessoa ou apaga o evento. */
export async function sincronizarVisita(visitId) {
  const v = visitaPorId(visitId);
  const vinculo = vinculoDaVisita(visitId);
  const deveTer = Boolean(v && contaDe(v.user_id));
  if (vinculo && (!deveTer || vinculo.user_id !== v.user_id)) await apagarEventoDaVisita(vinculo);
  if (!deveTer) return 'sem_evento';
  const atual = vinculoDaVisita(visitId);
  const corpo = eventoDaVisita(v);
  if (atual) {
    const r = await agenda(v.user_id, 'PATCH', `/${encodeURIComponent(atual.event_id)}`, corpo);
    if (r.ok) {
      db.prepare('UPDATE google_visit_events SET synced_at = ? WHERE visit_id = ?').run(agoraIso(), visitId);
      return 'atualizado';
    }
    if (r.status !== 404 && r.status !== 410) return 'erro';
    db.prepare('DELETE FROM google_visit_events WHERE visit_id = ?').run(visitId);
  }
  const r = await agenda(v.user_id, 'POST', '', corpo);
  if (!r.ok || !r.json?.id) return 'erro';
  db.prepare('INSERT OR REPLACE INTO google_visit_events (visit_id, user_id, event_id, synced_at) VALUES (?, ?, ?, ?)').run(
    visitId,
    v.user_id,
    r.json.id,
    agoraIso(),
  );
  return 'criado';
}

/** Manda para a agenda tudo o que está em aberto com prazo (a partir de 30 dias atrás) e as visitas de hoje em diante. */
export async function sincronizarTudo(userId) {
  const ids = db
    .prepare(
      `SELECT id FROM tasks WHERE assignee_id = ? AND parent_task_id IS NULL AND due_date IS NOT NULL
         AND (status <> 'done' OR id IN (SELECT task_id FROM google_events)) AND due_date >= ?`,
    )
    .all(userId, somarDias(hoje(), -30))
    .map((r) => r.id);
  let enviados = 0;
  let erros = 0;
  for (const id of ids) {
    const r = await sincronizarTarefa(id);
    if (r === 'criado' || r === 'atualizado') enviados++;
    if (r === 'erro') erros++;
  }
  const visitas = db.prepare('SELECT id FROM visits WHERE user_id = ? AND day >= ? ORDER BY day').all(userId, hoje()).map((r) => r.id);
  for (const id of visitas) {
    const r = await sincronizarVisita(id);
    if (r === 'criado' || r === 'atualizado') enviados++;
    if (r === 'erro') erros++;
  }
  return { enviados, erros };
}

// Fila: uma chamada por vez, para não atropelar duas edições seguidas da mesma tarefa.
let fila = Promise.resolve();
function enfileirar(tarefa) {
  fila = fila.then(tarefa).catch((e) => console.warn('[google]', e?.message || e));
  return fila;
}
export const filaGoogleVazia = () => fila;

const CAMPOS_DA_AGENDA = ['title', 'notes', 'status', 'priority', 'due_date', 'assignee_id', 'parent_task_id'];

export function ligarGoogle() {
  eventos.on('tarefa:criada', ({ tarefa }) => {
    if (googleConfigurado() && tarefa.due_date) enfileirar(() => sincronizarTarefa(tarefa.id));
  });
  eventos.on('tarefa:atualizada', ({ antes, depois }) => {
    if (!googleConfigurado() || !CAMPOS_DA_AGENDA.some((k) => antes[k] !== depois[k])) return;
    enfileirar(() => sincronizarTarefa(depois.id));
  });
  eventos.on('tarefa:excluida', ({ tarefa }) => {
    const vinculo = vinculoDe(tarefa.id);
    if (vinculo) enfileirar(() => apagarEvento(vinculo));
  });
  // Criada, mudada ou excluída: a sincronização confere o que existe e acerta a agenda.
  eventos.on('visita:mudou', ({ id }) => {
    if (!googleConfigurado()) return;
    const v = visitaPorId(id);
    if ((v && contaDe(v.user_id)) || vinculoDaVisita(id)) enfileirar(() => sincronizarVisita(id));
  });
}
