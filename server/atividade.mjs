// Atividade: o que cada pessoa fez no to-do, numa lista só (tela só do Diretor e do Desenvolvedor).
// Junta o andamento das tarefas (task_events) com o registro das visitas e das tarefas excluídas
// (activity_log). As frases são montadas aqui, para a tela só mostrar.
import { db, agoraIso, novoId } from './db.mjs';
import { ErroHttp } from './comum.mjs';
import { dataValida, inicioDoDia, somarDias } from './datas.mjs';

export function registrarAtividade({ autorId, entity, entityId = null, ownerId = null, clientId = null, kind, meta = null, source = 'painel' }) {
  db.prepare(
    `INSERT INTO activity_log (id, author_id, entity, entity_id, owner_id, client_id, kind, meta, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(novoId(), autorId ?? null, entity, entityId, ownerId, clientId, kind, meta ? JSON.stringify(meta) : null, source, agoraIso());
}

// ─── Frases ─────────────────────────────────────────────────────────────────
const STATUS_TAREFA = {
  inbox: 'Caixa de entrada',
  todo: 'A fazer',
  in_progress: 'Em andamento',
  waiting: 'Aguardando cliente',
  done: 'Concluída',
};
const TURNO = { manha: 'manhã', tarde: 'tarde', noite: 'noite' };
const SITUACAO = { planned: 'agendada', done: 'feita', missed: 'não aconteceu' };
const CAMPO_VISITA = { day: 'data', shift: 'turno', client: 'cliente', notes: 'observação', user: 'gestor' };

const dm = (ymd) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : 'sem prazo');
const primeiro = (nome) => String(nome || '').trim().split(/\s+/)[0] || 'alguém';
const corta = (s, n = 140) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function nomesDasPessoas() {
  const m = new Map();
  for (const u of db.prepare('SELECT id, name FROM users').all()) m.set(u.id, u.name);
  return m;
}

const tarefaRef = (e) => `#${e.seq} "${corta(e.title, 80)}"`;

function fraseDaTarefa(e, nomes) {
  const meta = e.meta ? JSON.parse(e.meta) : {};
  const ref = tarefaRef(e);
  switch (e.kind) {
    case 'created':
      return `criou a tarefa ${ref}${meta.assignee_id && meta.assignee_id !== e.author_id ? ` para ${primeiro(nomes.get(meta.assignee_id))}` : ''}`;
    case 'status':
      if (meta.to === 'done') return `concluiu a tarefa ${ref}`;
      if (meta.from === 'done') return `reabriu a tarefa ${ref}`;
      return `mudou a tarefa ${ref} para ${STATUS_TAREFA[meta.to] || meta.to}`;
    case 'due_changed':
      return meta.to ? `mudou o prazo de ${ref} de ${dm(meta.from)} para ${dm(meta.to)}` : `tirou o prazo de ${ref}`;
    case 'assigned':
      return `passou a tarefa ${ref} para ${primeiro(nomes.get(meta.to))}`;
    case 'comment':
      return `comentou em ${ref}: ${corta(e.body)}`;
    case 'attempt':
      return `${e.outcome === 'ok' ? 'resolveu' : 'tentou e não resolveu'} ${ref}${e.body ? `: ${corta(e.body)}` : ''}`;
    default:
      return `mexeu em ${ref}`;
  }
}

const visitaRef = (m) => `${m.cliente || 'cliente'} (${dm(m.day)}, ${TURNO[m.shift] || m.shift})`;

/** curta: dentro da própria visita, sem repetir cliente, data e turno. */
function fraseDoRegistro(r, nomes, { curta = false } = {}) {
  const m = r.meta ? JSON.parse(r.meta) : {};
  if (curta && r.entity === 'visit' && r.kind === 'status') return `marcou como ${SITUACAO[m.para] || m.para}`;
  const paraOutro = r.owner_id && r.owner_id !== r.author_id ? ` de ${primeiro(nomes.get(r.owner_id))}` : '';
  if (r.entity === 'task') return `excluiu a tarefa #${m.seq} "${corta(m.title, 80)}"`;
  switch (r.kind) {
    case 'created': {
      const rep = m.repetir ? ` · ${m.repetir}${m.total > 1 ? ` (${m.total} visitas marcadas)` : ''}` : '';
      return `marcou visita${paraOutro}: ${visitaRef(m)}${rep}`;
    }
    case 'imported':
      return `importou ${m.total} visita${m.total === 1 ? '' : 's'} da planilha${paraOutro ? ` para ${primeiro(nomes.get(r.owner_id))}` : ''}${m.de ? ` (${dm(m.de)} a ${dm(m.ate)})` : ''}`;
    case 'status':
      return `marcou como ${SITUACAO[m.para] || m.para} a visita${paraOutro}: ${visitaRef(m)}`;
    case 'changed': {
      const mud = Object.entries(m.mudancas || {})
        .map(([k, [de, para]]) => {
          const fmt = (v) => (k === 'day' ? dm(v) : k === 'shift' ? TURNO[v] || v : k === 'user' ? primeiro(nomes.get(v)) : v || 'vazio');
          return `${CAMPO_VISITA[k] || k} ${fmt(de)} → ${fmt(para)}`;
        })
        .join('; ');
      const resto = `${mud}${m.proximas ? ` (e mais ${m.proximas} da repetição)` : ''}`;
      return curta ? `mudou ${resto}` : `mudou a visita${paraOutro} ${visitaRef(m)}: ${resto}`;
    }
    case 'deleted':
      return `excluiu a visita${paraOutro}: ${visitaRef(m)}${m.total > 1 ? ` e as próximas da repetição (${m.total} no total)` : ''}`;
    default:
      return `mexeu numa visita${paraOutro}`;
  }
}

// ─── Lista ──────────────────────────────────────────────────────────────────
const LIMITE = 500;

/**
 * Tudo o que aconteceu entre de e ate (dias no fuso da operação), do mais novo para o mais velho.
 * pessoa: quem fez OU de quem é a tarefa/visita. tipo: 'tudo' | 'tarefas' | 'visitas'.
 */
export function listarAtividade({ de, ate, pessoa = null, cliente = null, tipo = 'tudo' }) {
  if (!dataValida(de) || !dataValida(ate) || ate < de) throw new ErroHttp(400, 'Período inválido.');
  if (somarDias(de, 92) < ate) throw new ErroHttp(400, 'Peça no máximo 3 meses por vez.');
  const ini = inicioDoDia(de);
  const fim = inicioDoDia(somarDias(ate, 1));
  const nomes = nomesDasPessoas();
  const itens = [];

  if (tipo !== 'visitas') {
    const filtros = ['e.created_at >= ?', 'e.created_at < ?'];
    const args = [ini, fim];
    if (pessoa) {
      filtros.push('(e.author_id = ? OR t.assignee_id = ?)');
      args.push(pessoa, pessoa);
    }
    if (cliente) {
      filtros.push('t.client_id = ?');
      args.push(cliente);
    }
    const rows = db
      .prepare(
        `SELECT e.id, e.task_id, e.author_id, e.kind, e.outcome, e.body, e.meta, e.source, e.created_at,
                t.seq, t.title, t.assignee_id
         FROM task_events e JOIN tasks t ON t.id = e.task_id
         WHERE ${filtros.join(' AND ')} ORDER BY e.created_at DESC LIMIT ${LIMITE + 1}`,
      )
      .all(...args);
    for (const e of rows) {
      itens.push({
        id: e.id,
        created_at: e.created_at,
        author_id: e.author_id,
        author_name: nomes.get(e.author_id) ?? null,
        entity: 'task',
        kind: e.kind,
        source: e.source,
        task_id: e.task_id,
        visit_id: null,
        texto: fraseDaTarefa(e, nomes),
      });
    }
  }

  const filtros = ['created_at >= ?', 'created_at < ?'];
  const args = [ini, fim];
  if (tipo === 'tarefas') filtros.push(`entity = 'task'`);
  if (tipo === 'visitas') filtros.push(`entity = 'visit'`);
  if (pessoa) {
    filtros.push('(author_id = ? OR owner_id = ?)');
    args.push(pessoa, pessoa);
  }
  if (cliente) {
    filtros.push('client_id = ?');
    args.push(cliente);
  }
  const rows = db
    .prepare(`SELECT * FROM activity_log WHERE ${filtros.join(' AND ')} ORDER BY created_at DESC LIMIT ${LIMITE + 1}`)
    .all(...args);
  for (const r of rows) {
    itens.push({
      id: r.id,
      created_at: r.created_at,
      author_id: r.author_id,
      author_name: nomes.get(r.author_id) ?? null,
      entity: r.entity,
      kind: r.kind,
      source: r.source,
      task_id: null,
      visit_id: r.entity === 'visit' ? r.entity_id : null,
      texto: fraseDoRegistro(r, nomes),
    });
  }

  itens.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { itens: itens.slice(0, LIMITE), cortado: itens.length > LIMITE };
}

/** Histórico de uma visita: quem marcou e tudo o que mudou depois. */
export function historicoDaVisita(visitId) {
  const v = db.prepare('SELECT created_by, created_at FROM visits WHERE id = ?').get(visitId);
  if (!v) throw new ErroHttp(404, 'Visita não encontrada.');
  const nomes = nomesDasPessoas();
  const linhas = db
    .prepare(`SELECT * FROM activity_log WHERE entity = 'visit' AND entity_id = ? AND kind <> 'created' ORDER BY created_at DESC`)
    .all(visitId)
    .map((r) => ({ created_at: r.created_at, author_name: nomes.get(r.author_id) ?? null, source: r.source, texto: fraseDoRegistro(r, nomes, { curta: true }) }));
  linhas.push({ created_at: v.created_at, author_name: nomes.get(v.created_by) ?? null, source: 'painel', texto: 'marcou a visita' });
  return linhas;
}
