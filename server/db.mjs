import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.NICO_DATA_DIR ? path.resolve(process.env.NICO_DATA_DIR) : path.join(RAIZ, 'data');

// NICO_DB=:memory: é usado pelos testes: cada processo de teste tem o próprio banco vazio.
export const EM_MEMORIA = process.env.NICO_DB === ':memory:';
if (!EM_MEMORIA) fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = EM_MEMORIA ? ':memory:' : path.join(DATA_DIR, 'nico-task.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

// ─── Esquema ────────────────────────────────────────────────────────────────
// Versão guardada em PRAGMA user_version. Mudança futura de esquema = novo bloco
// em MIGRACOES, nunca editar um bloco que já rodou em produção.
const MIGRACOES = [
  // v1: pessoas, sessões, tarefas, checklist, etiquetas, andamento, tokens da API, ajustes
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('ceo', 'gestor')),
    phone         TEXT,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );
  CREATE UNIQUE INDEX idx_users_phone ON users(phone) WHERE phone IS NOT NULL;

  CREATE TABLE sessions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    ip           TEXT,
    user_agent   TEXT,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE tasks (
    id             TEXT PRIMARY KEY,
    seq            INTEGER NOT NULL UNIQUE,
    title          TEXT NOT NULL,
    notes          TEXT,
    status         TEXT NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox', 'todo', 'in_progress', 'done')),
    priority       TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
    start_date     TEXT,
    due_date       TEXT,
    completed_at   TEXT,
    is_important   INTEGER NOT NULL DEFAULT 0,
    is_urgent      INTEGER NOT NULL DEFAULT 0,
    time_sphere    TEXT CHECK (time_sphere IN ('importante', 'urgente', 'circunstancial')),
    parent_task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
    position       REAL NOT NULL DEFAULT 0,
    is_focus_today INTEGER NOT NULL DEFAULT 0,
    assignee_id    TEXT NOT NULL REFERENCES users(id),
    created_by     TEXT NOT NULL REFERENCES users(id),
    source         TEXT NOT NULL DEFAULT 'painel' CHECK (source IN ('painel', 'whatsapp')),
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX idx_tasks_assignee ON tasks(assignee_id);
  CREATE INDEX idx_tasks_created_by ON tasks(created_by);
  CREATE INDEX idx_tasks_parent ON tasks(parent_task_id);
  CREATE INDEX idx_tasks_due ON tasks(due_date);

  CREATE TABLE checklist_items (
    id         TEXT PRIMARY KEY,
    task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    is_done    INTEGER NOT NULL DEFAULT 0,
    position   REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_checklist_task ON checklist_items(task_id);

  CREATE TABLE tags (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color      TEXT NOT NULL DEFAULT 'slate',
    created_at TEXT NOT NULL
  );

  CREATE TABLE task_tags (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    tag_id  TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, tag_id)
  );

  -- Andamento: tudo o que aconteceu com a tarefa (criação, tentativas de contato,
  -- comentários, mudança de status, de prazo e de responsável). É a resposta para
  -- "foi feito? conseguiu falar?".
  CREATE TABLE task_events (
    id         TEXT PRIMARY KEY,
    task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    author_id  TEXT REFERENCES users(id),
    kind       TEXT NOT NULL CHECK (kind IN ('created', 'comment', 'attempt', 'status', 'assigned', 'due_changed')),
    outcome    TEXT CHECK (outcome IN ('ok', 'fail')),
    body       TEXT,
    meta       TEXT,
    source     TEXT NOT NULL DEFAULT 'painel' CHECK (source IN ('painel', 'whatsapp')),
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_events_task ON task_events(task_id, created_at);

  CREATE TABLE api_tokens (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    prefix       TEXT NOT NULL,
    token_hash   TEXT NOT NULL UNIQUE,
    created_by   TEXT NOT NULL REFERENCES users(id),
    created_at   TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at   TEXT
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Lembretes diários já enviados (um por tipo e dia), para não mandar duas vezes.
  CREATE TABLE sent_reminders (
    kind TEXT NOT NULL,
    day  TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    PRIMARY KEY (kind, day)
  );
  `,
  // v2: reuniões de alinhamento (data e combinados). A pauta é montada a partir das tarefas.
  `
  CREATE TABLE meetings (
    id         TEXT PRIMARY KEY,
    held_on    TEXT NOT NULL,
    notes      TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_meetings_held_on ON meetings(held_on);
  `,
  // v3: Google Agenda de cada pessoa (to-do → Google). O refresh token fica cifrado.
  // google_events sem chave estrangeira de propósito: quando a tarefa é excluída, o vínculo
  // ainda precisa existir para apagar o evento na agenda.
  `
  CREATE TABLE google_accounts (
    user_id       TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email         TEXT,
    refresh_token TEXT NOT NULL,
    calendar_id   TEXT NOT NULL DEFAULT 'primary',
    connected_at  TEXT NOT NULL,
    last_error    TEXT
  );
  CREATE TABLE google_events (
    task_id   TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL,
    event_id  TEXT NOT NULL,
    synced_at TEXT NOT NULL
  );
  `,
  // v4: foto de perfil (fora da tabela users para não carregar a imagem em toda consulta de pessoas)
  `
  CREATE TABLE user_photos (
    user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    image      BLOB NOT NULL,
    mime       TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  // v5: cargo que aparece na tela. O acesso continua pelo role: "desenvolvedor" tem role ceo (acesso de Diretor).
  `
  ALTER TABLE users ADD COLUMN cargo TEXT;
  `,
  // v6: status "Aguardando cliente" (waiting). O SQLite não muda CHECK com ALTER: refaz a tabela tasks.
  { semChavesEstrangeiras: true, rodar: refazerTasksComAguardando },
  // v7: cliente / loja de cada demanda
  `
  CREATE TABLE clients (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  ALTER TABLE tasks ADD COLUMN client_id TEXT REFERENCES clients(id) ON DELETE SET NULL;
  CREATE INDEX idx_tasks_client ON tasks(client_id);
  `,
  // v8: conversa de cada pessoa com o Nico (site e WhatsApp). Só o texto: sem mídia guardada.
  `
  CREATE TABLE nico_mensagens (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    papel      TEXT NOT NULL CHECK (papel IN ('pessoa', 'nico')),
    canal      TEXT NOT NULL CHECK (canal IN ('painel', 'whatsapp')),
    texto      TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_nico_mensagens_user ON nico_mensagens(user_id, created_at);
  `,
  // v9: agenda de visitas presenciais (dia + turno + cliente), com repetição. As visitas de uma
  // repetição são gravadas uma a uma até um horizonte, e cada uma pode ser mudada sozinha.
  // google_visit_events sem chave estrangeira pelo mesmo motivo de google_events.
  `
  CREATE TABLE visit_series (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id),
    client_id       TEXT REFERENCES clients(id) ON DELETE SET NULL,
    shift           TEXT NOT NULL CHECK (shift IN ('manha', 'tarde', 'noite')),
    notes           TEXT,
    rule            TEXT NOT NULL CHECK (rule IN ('semanal', 'quinzenal', 'mensal')),
    start_date      TEXT NOT NULL,
    end_date        TEXT,
    generated_until TEXT NOT NULL,
    created_by      TEXT NOT NULL REFERENCES users(id),
    created_at      TEXT NOT NULL
  );
  CREATE TABLE visits (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id),
    client_id  TEXT REFERENCES clients(id) ON DELETE SET NULL,
    day        TEXT NOT NULL,
    shift      TEXT NOT NULL CHECK (shift IN ('manha', 'tarde', 'noite')),
    notes      TEXT,
    status     TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'missed')),
    series_id  TEXT REFERENCES visit_series(id) ON DELETE SET NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_visits_day ON visits(day);
  CREATE INDEX idx_visits_user_day ON visits(user_id, day);
  CREATE INDEX idx_visits_series ON visits(series_id);
  CREATE TABLE google_visit_events (
    visit_id  TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL,
    event_id  TEXT NOT NULL,
    synced_at TEXT NOT NULL
  );
  `,
  // v10: registro do que foi feito nas visitas e das tarefas excluídas (o resto das tarefas já fica
  // em task_events). Sem chave estrangeira na visita/tarefa: o registro fica mesmo depois de excluída.
  // owner_id = de quem é a visita/tarefa; client_id para o filtro de cliente da tela Atividade.
  `
  CREATE TABLE activity_log (
    id         TEXT PRIMARY KEY,
    author_id  TEXT REFERENCES users(id),
    entity     TEXT NOT NULL CHECK (entity IN ('task', 'visit')),
    entity_id  TEXT,
    owner_id   TEXT,
    client_id  TEXT,
    kind       TEXT NOT NULL,
    meta       TEXT,
    source     TEXT NOT NULL DEFAULT 'painel',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_activity_created ON activity_log(created_at);
  CREATE INDEX idx_activity_entity ON activity_log(entity, entity_id);
  CREATE INDEX idx_events_created ON task_events(created_at);
  `,
  // v11: aba Clientes. Quais gestores cuidam de cada cliente (o Diretor marca; começa pela agenda de
  // visitas) e a qual restaurante do Nico (a plataforma de lojas) o cliente corresponde, para o financeiro.
  `
  CREATE TABLE client_managers (
    client_id  TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (client_id, user_id)
  );
  CREATE INDEX idx_client_managers_user ON client_managers(user_id);
  ALTER TABLE clients ADD COLUMN nico_restaurant_id TEXT;
  ALTER TABLE clients ADD COLUMN nico_restaurant_name TEXT;
  INSERT OR IGNORE INTO client_managers (client_id, user_id, created_at)
    SELECT DISTINCT v.client_id, v.user_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    FROM visits v
    JOIN users u ON u.id = v.user_id
    JOIN clients c ON c.id = v.client_id
    WHERE v.client_id IS NOT NULL AND u.role = 'gestor' AND u.active = 1 AND c.active = 1;
  `,
];

/** Recria a tabela tasks com o mesmo esquema, só acrescentando 'waiting' na lista de status. */
function refazerTasksComAguardando() {
  const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").get();
  const antigo = "'in_progress', 'done')";
  if (!sql.includes(antigo)) throw new Error('Migração v6: lista de status da tabela tasks não encontrada.');
  const indices = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tasks' AND sql IS NOT NULL")
    .all()
    .map((r) => r.sql);
  const nova = sql.replace(antigo, "'in_progress', 'waiting', 'done')").replace(/CREATE TABLE "?tasks"?/, 'CREATE TABLE tasks_nova');
  db.exec(nova);
  db.exec('INSERT INTO tasks_nova SELECT * FROM tasks');
  db.exec('DROP TABLE tasks');
  db.exec('ALTER TABLE tasks_nova RENAME TO tasks');
  for (const s of indices) db.exec(s);
}

function migrar() {
  const atual = Number(db.prepare('PRAGMA user_version').get().user_version) || 0;
  for (let v = atual; v < MIGRACOES.length; v++) {
    const m = MIGRACOES[v];
    if (typeof m === 'string') {
      emTransacao(() => {
        db.exec(m);
        db.exec(`PRAGMA user_version = ${v + 1}`);
      });
      continue;
    }
    // Refazer tabela: chaves estrangeiras desligadas fora da transação (o SQLite exige), conferidas no fim
    if (m.semChavesEstrangeiras) db.exec('PRAGMA foreign_keys = OFF');
    try {
      emTransacao(() => {
        m.rodar();
        const quebradas = db.prepare('PRAGMA foreign_key_check').all();
        if (quebradas.length) throw new Error(`Migração v${v + 1}: ${quebradas.length} referência(s) quebrada(s).`);
        db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    } finally {
      if (m.semChavesEstrangeiras) db.exec('PRAGMA foreign_keys = ON');
    }
  }
}

// ─── Utilidades ─────────────────────────────────────────────────────────────
export const agoraIso = () => new Date().toISOString();
export const novoId = () => crypto.randomUUID();

let profundidade = 0;
/** Roda fn numa transação (aninhamento vira parte da transação de fora). */
export function emTransacao(fn) {
  if (profundidade > 0) return fn();
  profundidade++;
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    profundidade--;
  }
}

export function lerAjuste(chave, padrao) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(chave);
  if (!row) return padrao;
  try {
    return JSON.parse(row.value);
  } catch {
    return padrao;
  }
}

export function gravarAjuste(chave, valor) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    chave,
    JSON.stringify(valor),
  );
}

migrar();
