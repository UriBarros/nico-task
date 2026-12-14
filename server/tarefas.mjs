import { db, agoraIso, novoId, emTransacao } from './db.mjs';
import { ErroHttp, eventos, textoLimpo } from './comum.mjs';
import { dataValida, hoje, somarDias } from './datas.mjs';
import { registrarAtividade } from './atividade.mjs';

// waiting = aguardando o cliente: continua aberta, mas não conta como atrasada nem entra na cobrança
export const STATUS = ['inbox', 'todo', 'in_progress', 'waiting', 'done'];
export const PRIORIDADES = ['none', 'low', 'medium', 'high', 'urgent'];
export const ESFERAS = ['importante', 'urgente', 'circunstancial'];
const CORES_ETIQUETA = ['slate', 'lilas', 'coral', 'azul', 'menta', 'sol'];

// ─── Leitura ────────────────────────────────────────────────────────────────
const SELECT_TAREFA = `
  SELECT t.*,
    (SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = t.id) AS checklist_total,
    (SELECT COUNT(*) FROM checklist_items c WHERE c.task_id = t.id AND c.is_done = 1) AS checklist_done,
    (SELECT COUNT(*) FROM task_events e WHERE e.task_id = t.id AND e.kind = 'attempt') AS attempts,
    (SELECT e.outcome FROM task_events e WHERE e.task_id = t.id AND e.kind = 'attempt'
       ORDER BY e.created_at DESC, e.rowid DESC LIMIT 1) AS last_attempt,
    (SELECT MAX(e.created_at) FROM task_events e WHERE e.task_id = t.id) AS last_event_at,
    (SELECT json_group_array(json_object('id', g.id, 'name', g.name, 'color', g.color))
       FROM task_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.task_id = t.id) AS tags_json,
    (SELECT k.name FROM clients k WHERE k.id = t.client_id) AS client_name
  FROM tasks t`;

/** Quem vê a tarefa: o Diretor vê todas; o gestor, as que são dele ou que ele criou. */
const FILTRO_VISIVEL = `(? = 'ceo' OR t.assignee_id = ? OR t.created_by = ?)`;
const paramsVisivel = (p) => [p.role, p.id, p.id];

function normalizar(row) {
  if (!row) return null;
  let tags = [];
  try {
    tags = JSON.parse(row.tags_json || '[]');
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    seq: row.seq,
    title: row.title,
    notes: row.notes,
    status: row.status,
    priority: row.priority,
    start_date: row.start_date,
    due_date: row.due_date,
    completed_at: row.completed_at,
    is_important: Boolean(row.is_important),
    is_urgent: Boolean(row.is_urgent),
    time_sphere: row.time_sphere,
    parent_task_id: row.parent_task_id,
    position: row.position,
    is_focus_today: Boolean(row.is_focus_today),
    assignee_id: row.assignee_id,
    client_id: row.client_id ?? null,
    client_name: row.client_name ?? null,
    created_by: row.created_by,
    source: row.source,
    created_at: row.created_at,
    updated_at: row.updated_at,
    checklist_total: row.checklist_total ?? 0,
    checklist_done: row.checklist_done ?? 0,
    attempts: row.attempts ?? 0,
    last_attempt: row.last_attempt ?? null,
    last_event_at: row.last_event_at ?? null,
    tags,
  };
}

/** Tarefas que a pessoa vê. Concluídas só dos últimos `diasConcluidas` dias (padrão 60). */
export function listarTarefas(pessoa, { diasConcluidas = 60 } = {}) {
  const limite = new Date(Date.now() - diasConcluidas * 86400000).toISOString();
  return db
    .prepare(
      `${SELECT_TAREFA}
       WHERE t.parent_task_id IS NULL AND ${FILTRO_VISIVEL}
         AND (t.status <> 'done' OR t.completed_at >= ?)
       ORDER BY t.position, t.created_at`,
    )
    .all(...paramsVisivel(pessoa), limite)
    .map(normalizar);
}

export function buscarTarefa(id) {
  return normalizar(db.prepare(`${SELECT_TAREFA} WHERE t.id = ?`).get(id));
}

export function podeVer(pessoa, tarefa) {
  return pessoa.role === 'ceo' || tarefa.assignee_id === pessoa.id || tarefa.created_by === pessoa.id;
}

/** Tarefa visível ou 404 (não conta que ela existe para quem não pode ver). */
export function tarefaVisivel(pessoa, id) {
  const t = buscarTarefa(id);
  if (!t || !podeVer(pessoa, t)) throw new ErroHttp(404, 'Tarefa não encontrada.');
  return t;
}

/** Aceita o id (uuid) ou o código curto (#12 ou 12). */
export function tarefaPorReferencia(pessoa, ref) {
  const s = String(ref || '').trim().replace(/^#/, '');
  if (/^\d+$/.test(s)) {
    const row = db.prepare('SELECT id FROM tasks WHERE seq = ?').get(Number(s));
    if (!row) throw new ErroHttp(404, `Tarefa #${s} não encontrada.`);
    return tarefaVisivel(pessoa, row.id);
  }
  return tarefaVisivel(pessoa, s);
}

// ─── Validação ──────────────────────────────────────────────────────────────
function bool(v) {
  return v === true || v === 1 || v === '1' || v === 'true';
}

function validar(entrada, { criando }) {
  const c = {};
  const tem = (k) => Object.prototype.hasOwnProperty.call(entrada, k) && entrada[k] !== undefined;

  if (criando || tem('title')) {
    const titulo = textoLimpo(entrada.title, 300);
    if (!titulo) throw new ErroHttp(400, 'Dê um título para a tarefa.');
    c.title = titulo;
  }
  if (tem('notes')) c.notes = textoLimpo(entrada.notes, 10000);
  if (tem('status')) {
    if (!STATUS.includes(entrada.status)) throw new ErroHttp(400, 'Status inválido.');
    c.status = entrada.status;
  }
  if (tem('priority')) {
    if (!PRIORIDADES.includes(entrada.priority)) throw new ErroHttp(400, 'Prioridade inválida.');
    c.priority = entrada.priority;
  }
  for (const k of ['start_date', 'due_date']) {
    if (!tem(k)) continue;
    if (entrada[k] === null || entrada[k] === '') c[k] = null;
    else if (dataValida(entrada[k])) c[k] = entrada[k];
    else throw new ErroHttp(400, 'Data inválida.');
  }
  for (const k of ['is_important', 'is_urgent', 'is_focus_today']) if (tem(k)) c[k] = bool(entrada[k]) ? 1 : 0;
  if (tem('time_sphere')) {
    if (entrada.time_sphere !== null && !ESFERAS.includes(entrada.time_sphere)) throw new ErroHttp(400, 'Esfera inválida.');
    c.time_sphere = entrada.time_sphere;
  }
  if (tem('position')) {
    const n = Number(entrada.position);
    if (!Number.isFinite(n)) throw new ErroHttp(400, 'Posição inválida.');
    c.position = n;
  }
  if (tem('assignee_id')) c.assignee_id = String(entrada.assignee_id);
  if (tem('client_id')) {
    if (entrada.client_id === null || entrada.client_id === '') c.client_id = null;
    else if (db.prepare('SELECT 1 FROM clients WHERE id = ?').get(String(entrada.client_id))) c.client_id = String(entrada.client_id);
    else throw new ErroHttp(400, 'Cliente inválido.');
  }
  return c;
}

function conferirResponsavel(pessoa, responsavelId) {
  const alvo = db.prepare('SELECT id, active FROM users WHERE id = ?').get(responsavelId);
  if (!alvo || !alvo.active) throw new ErroHttp(400, 'Responsável inválido.');
  if (pessoa.role !== 'ceo' && responsavelId !== pessoa.id) {
    throw new ErroHttp(403, 'Só o Diretor passa tarefa para outra pessoa.');
  }
}

function registrar(taskId, autorId, kind, { outcome = null, body = null, meta = null, source = 'painel' } = {}) {
  db.prepare(
    `INSERT INTO task_events (id, task_id, author_id, kind, outcome, body, meta, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(novoId(), taskId, autorId, kind, outcome, body, meta ? JSON.stringify(meta) : null, source, agoraIso());
}

// ─── Escrita ────────────────────────────────────────────────────────────────
export function criarTarefa(pessoa, entrada, { source = 'painel' } = {}) {
  const tarefa = emTransacao(() => {
    const c = validar(entrada, { criando: true });
    const responsavel = c.assignee_id || pessoa.id;
    conferirResponsavel(pessoa, responsavel);
    const agora = agoraIso();
    const id = novoId();
    const seq = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM tasks').get().n;
    // Nova tarefa entra no topo da lista
    const posicao = c.position ?? (db.prepare('SELECT COALESCE(MIN(position), 0) - 1 AS p FROM tasks').get().p);
    const status = c.status || 'inbox';
    db.prepare(
      `INSERT INTO tasks (id, seq, title, notes, status, priority, start_date, due_date, completed_at,
         is_important, is_urgent, time_sphere, parent_task_id, position, is_focus_today,
         assignee_id, created_by, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      seq,
      c.title,
      c.notes ?? null,
      status,
      c.priority || 'none',
      c.start_date ?? null,
      c.due_date ?? null,
      status === 'done' ? agora : null,
      c.is_important ?? 0,
      c.is_urgent ?? 0,
      c.time_sphere ?? null,
      posicao,
      c.is_focus_today ?? 0,
      responsavel,
      pessoa.id,
      source,
      agora,
      agora,
    );
    if (c.client_id) db.prepare('UPDATE tasks SET client_id = ? WHERE id = ?').run(c.client_id, id);
    registrar(id, pessoa.id, 'created', { meta: { assignee_id: responsavel }, source });
    return buscarTarefa(id);
  });
  eventos.emit('tarefa:criada', { tarefa, autor: pessoa, source });
  return tarefa;
}

export function atualizarTarefa(pessoa, id, entrada, { source = 'painel' } = {}) {
  let antes;
  const depois = emTransacao(() => {
    antes = tarefaVisivel(pessoa, id);
    const c = validar(entrada, { criando: false });
    if (c.assignee_id !== undefined && c.assignee_id !== antes.assignee_id) conferirResponsavel(pessoa, c.assignee_id);
    else delete c.assignee_id;

    if (c.status !== undefined && c.status !== antes.status) {
      if (c.status === 'done') c.completed_at = agoraIso();
      else if (antes.status === 'done') c.completed_at = null;
    }
    const chaves = Object.keys(c);
    if (!chaves.length) return antes;
    db.prepare(`UPDATE tasks SET ${chaves.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(
      ...chaves.map((k) => c[k]),
      agoraIso(),
      id,
    );

    if (c.status !== undefined && c.status !== antes.status) {
      registrar(id, pessoa.id, 'status', { meta: { from: antes.status, to: c.status }, source });
    }
    if (c.due_date !== undefined && c.due_date !== antes.due_date) {
      registrar(id, pessoa.id, 'due_changed', { meta: { from: antes.due_date, to: c.due_date }, source });
    }
    if (c.assignee_id !== undefined) {
      registrar(id, pessoa.id, 'assigned', { meta: { from: antes.assignee_id, to: c.assignee_id }, source });
    }
    return buscarTarefa(id);
  });
  if (depois !== antes) eventos.emit('tarefa:atualizada', { antes, depois, autor: pessoa, source });
  return depois;
}

export function excluirTarefa(pessoa, id) {
  const t = tarefaVisivel(pessoa, id);
  if (pessoa.role !== 'ceo' && t.created_by !== pessoa.id) {
    throw new ErroHttp(403, 'Só quem criou a tarefa (ou o Diretor) pode excluir.');
  }
  emTransacao(() => {
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    // O andamento some junto com a tarefa: a exclusão fica registrada na Atividade
    registrarAtividade({
      autorId: pessoa.id,
      entity: 'task',
      entityId: id,
      ownerId: t.assignee_id,
      clientId: t.client_id,
      kind: 'deleted',
      meta: { seq: t.seq, title: t.title },
    });
  });
  eventos.emit('tarefa:excluida', { tarefa: t, autor: pessoa });
  return t;
}

// ─── Andamento ──────────────────────────────────────────────────────────────
export function listarAndamento(pessoa, taskId) {
  tarefaVisivel(pessoa, taskId);
  return db
    .prepare(
      `SELECT e.id, e.kind, e.outcome, e.body, e.meta, e.source, e.created_at, e.author_id, u.name AS author_name
       FROM task_events e LEFT JOIN users u ON u.id = e.author_id
       WHERE e.task_id = ? ORDER BY e.created_at DESC, e.rowid DESC`,
    )
    .all(taskId)
    .map((e) => ({ ...e, meta: e.meta ? JSON.parse(e.meta) : null }));
}

/**
 * Comentário ou resultado ("resolveu" = ok, "não resolveu" = fail).
 * Com concluir: true, o "resolveu" também conclui a tarefa (é o que o painel manda).
 */
export function registrarAndamento(pessoa, taskId, entrada, { source = 'painel' } = {}) {
  const tarefa = tarefaVisivel(pessoa, taskId);
  const kind = entrada.kind;
  if (!['comment', 'attempt'].includes(kind)) throw new ErroHttp(400, 'Tipo de registro inválido.');
  const body = textoLimpo(entrada.body, 4000);
  let outcome = null;
  if (kind === 'attempt') {
    if (!['ok', 'fail'].includes(entrada.outcome)) throw new ErroHttp(400, 'Diga se resolveu ou não.');
    outcome = entrada.outcome;
  } else if (!body) {
    throw new ErroHttp(400, 'Escreva o comentário.');
  }
  registrar(taskId, pessoa.id, kind, { outcome, body, source });
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(agoraIso(), taskId);
  if (outcome === 'ok' && entrada.concluir && tarefa.status !== 'done') atualizarTarefa(pessoa, taskId, { status: 'done' }, { source });
  const depois = buscarTarefa(taskId);
  eventos.emit('tarefa:andamento', { tarefa: depois, autor: pessoa, kind, outcome, body, source });
  return { tarefa: depois, andamento: listarAndamento(pessoa, taskId) };
}

// ─── Checklist ──────────────────────────────────────────────────────────────
export function listarChecklist(pessoa, taskId) {
  tarefaVisivel(pessoa, taskId);
  return db
    .prepare('SELECT * FROM checklist_items WHERE task_id = ? ORDER BY position, created_at')
    .all(taskId)
    .map((i) => ({ ...i, is_done: Boolean(i.is_done) }));
}

export function criarItem(pessoa, taskId, entrada) {
  tarefaVisivel(pessoa, taskId);
  const titulo = textoLimpo(entrada.title, 300);
  if (!titulo) throw new ErroHttp(400, 'Escreva o item.');
  const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM checklist_items WHERE task_id = ?').get(taskId).p;
  const id = novoId();
  db.prepare('INSERT INTO checklist_items (id, task_id, title, is_done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)').run(
    id,
    taskId,
    titulo,
    pos,
    agoraIso(),
  );
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(agoraIso(), taskId);
  return listarChecklist(pessoa, taskId);
}

function itemVisivel(pessoa, itemId) {
  const item = db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(itemId);
  if (!item) throw new ErroHttp(404, 'Item não encontrado.');
  tarefaVisivel(pessoa, item.task_id);
  return item;
}

export function atualizarItem(pessoa, itemId, entrada) {
  const item = itemVisivel(pessoa, itemId);
  const c = {};
  if (entrada.title !== undefined) {
    const t = textoLimpo(entrada.title, 300);
    if (!t) throw new ErroHttp(400, 'Escreva o item.');
    c.title = t;
  }
  if (entrada.is_done !== undefined) c.is_done = bool(entrada.is_done) ? 1 : 0;
  if (entrada.position !== undefined) {
    const n = Number(entrada.position);
    if (!Number.isFinite(n)) throw new ErroHttp(400, 'Posição inválida.');
    c.position = n;
  }
  const chaves = Object.keys(c);
  if (chaves.length) {
    db.prepare(`UPDATE checklist_items SET ${chaves.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
      ...chaves.map((k) => c[k]),
      itemId,
    );
    db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(agoraIso(), item.task_id);
  }
  return listarChecklist(pessoa, item.task_id);
}

export function excluirItem(pessoa, itemId) {
  const item = itemVisivel(pessoa, itemId);
  db.prepare('DELETE FROM checklist_items WHERE id = ?').run(itemId);
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(agoraIso(), item.task_id);
  return listarChecklist(pessoa, item.task_id);
}

// ─── Etiquetas ──────────────────────────────────────────────────────────────
export function listarEtiquetas() {
  return db.prepare('SELECT id, name, color FROM tags ORDER BY name COLLATE NOCASE').all();
}

export function adicionarEtiqueta(pessoa, taskId, nome) {
  tarefaVisivel(pessoa, taskId);
  const n = textoLimpo(nome, 40);
  if (!n) throw new ErroHttp(400, 'Escreva o nome da etiqueta.');
  return emTransacao(() => {
    let tag = db.prepare('SELECT id FROM tags WHERE name = ?').get(n);
    if (!tag) {
      const total = db.prepare('SELECT COUNT(*) AS n FROM tags').get().n;
      tag = { id: novoId() };
      db.prepare('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)').run(
        tag.id,
        n,
        CORES_ETIQUETA[total % CORES_ETIQUETA.length],
        agoraIso(),
      );
    }
    db.prepare('INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?, ?)').run(taskId, tag.id);
    db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(agoraIso(), taskId);
    return buscarTarefa(taskId);
  });
}

export function removerEtiqueta(pessoa, taskId, tagId) {
  tarefaVisivel(pessoa, taskId);
  db.prepare('DELETE FROM task_tags WHERE task_id = ? AND tag_id = ?').run(taskId, tagId);
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(agoraIso(), taskId);
  return buscarTarefa(taskId);
}

// ─── Tarefas de boas-vindas ─────────────────────────────────────────────────
export function semearBoasVindas(userId) {
  const dono = { id: userId, role: 'ceo' };
  const base = hoje();
  const boasVindas = criarTarefaSilenciosa(dono, {
    title: 'Bem-vindo(a) ao to-do · Task.ia 👋',
    notes:
      'Aqui ficam as demandas da equipe. Clique numa tarefa para ver os detalhes, marcar se resolveu ou não e acompanhar o andamento.',
    status: 'todo',
    is_focus_today: true,
  });
  for (const item of ['Cadastrar os gestores em Equipe', 'Passar a primeira tarefa para um gestor', 'Conectar o WhatsApp em Ajustes']) {
    criarItem(dono, boasVindas.id, { title: item });
  }
  const planejar = criarTarefaSilenciosa(dono, {
    title: 'Planejar o dia de amanhã',
    status: 'todo',
    priority: 'high',
    due_date: somarDias(base, 1),
  });
  const ler = criarTarefaSilenciosa(dono, { title: 'Ler artigo sobre produtividade', status: 'inbox', priority: 'low' });
  // Cada tarefa nova entra no topo; aqui a de boas-vindas fica em primeiro
  const posicao = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
  [boasVindas, planejar, ler].forEach((t, i) => posicao.run(i, t.id));
}

function criarTarefaSilenciosa(pessoa, entrada) {
  // Igual a criarTarefa, mas sem avisar ninguém no WhatsApp
  const ouvintes = eventos.listeners('tarefa:criada');
  eventos.removeAllListeners('tarefa:criada');
  try {
    return criarTarefa(pessoa, entrada);
  } finally {
    for (const o of ouvintes) eventos.on('tarefa:criada', o);
  }
}
