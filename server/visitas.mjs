// Agenda de visitas presenciais: cada gestor tem visitas por dia e turno (manhã, tarde, noite) a um
// cliente / loja. Mesmas regras das tarefas: o gestor vê e mexe nas dele; o Diretor vê e marca para todos.
// Repetição (toda semana, a cada 2 semanas, todo mês na mesma semana): as visitas são gravadas uma a uma
// até um horizonte, para cada uma poder mudar sozinha, e o horizonte anda sozinho com o tempo.
import { db, agoraIso, novoId, emTransacao } from './db.mjs';
import { ErroHttp, eventos, semAcento, textoLimpo } from './comum.mjs';
import { dataValida, hoje, somarDias } from './datas.mjs';
import { clientePorNome, ehNomeReservado } from './clientes.mjs';
import { registrarAtividade } from './atividade.mjs';

const NOME_REGRA = { semanal: 'toda semana', quinzenal: 'a cada 2 semanas', mensal: 'todo mês na mesma semana' };
const nomeDoCliente = (id) => (id ? (db.prepare('SELECT name FROM clients WHERE id = ?').get(id)?.name ?? null) : null);

export const TURNOS = ['manha', 'tarde', 'noite'];
export const REGRAS = ['semanal', 'quinzenal', 'mensal'];
const STATUS = ['planned', 'done', 'missed'];

/** Quantos dias à frente as repetições ficam gravadas. */
export const HORIZONTE_DIAS = 120;
/** Limite de quanto à frente a tela pode pedir (estende as repetições até lá). */
const LIMITE_FUTURO = 400;

const ehCeo = (p) => p.role === 'ceo';

// ─── Datas da repetição ─────────────────────────────────────────────────────
const diaDaSemanaDe = (ymd) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const ultimoDiaDoMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Semana do mês da data (1ª a 4ª); 5 = última. */
export const semanaDoMes = (ymd) => {
  const d = Number(ymd.slice(8, 10));
  const [y, m] = ymd.split('-').map(Number);
  return d + 7 > ultimoDiaDoMes(y, m) ? 5 : Math.ceil(d / 7);
};

/** A n-ésima (1-4) ou a última (5) ocorrência do dia da semana no mês. */
function enesimoDiaDaSemana(y, m, diaSemana, n) {
  if (n >= 5) {
    const ultimo = ultimoDiaDoMes(y, m);
    const ymd = `${y}-${String(m).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`;
    return somarDias(ymd, -((diaDaSemanaDe(ymd) - diaSemana + 7) % 7));
  }
  const primeiro = `${y}-${String(m).padStart(2, '0')}-01`;
  return somarDias(primeiro, ((diaSemana - diaDaSemanaDe(primeiro) + 7) % 7) + (n - 1) * 7);
}

/** Datas da repetição entre de e ate (inclusive), a partir do início da série. */
export function datasDaRepeticao({ rule, start_date, end_date }, de, ate) {
  const fim = end_date && end_date < ate ? end_date : ate;
  const inicio = de > start_date ? de : start_date;
  const out = [];
  if (inicio > fim) return out;
  if (rule === 'mensal') {
    const ds = diaDaSemanaDe(start_date);
    const n = semanaDoMes(start_date);
    let [y, m] = start_date.split('-').map(Number);
    for (let i = 0; i < 600; i++) {
      const d = enesimoDiaDaSemana(y, m, ds, n);
      if (d > fim) break;
      if (d >= inicio) out.push(d);
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    return out;
  }
  const passo = rule === 'quinzenal' ? 14 : 7;
  for (let d = start_date; d <= fim; d = somarDias(d, passo)) if (d >= inicio) out.push(d);
  return out;
}

// ─── Leitura ────────────────────────────────────────────────────────────────
const SELECT = `
  SELECT v.*, c.name AS client_name, s.rule AS serie_rule, s.end_date AS serie_end_date
  FROM visits v
  LEFT JOIN clients c ON c.id = v.client_id
  LEFT JOIN visit_series s ON s.id = v.series_id`;

const publica = (r) => ({
  id: r.id,
  user_id: r.user_id,
  client_id: r.client_id,
  client_name: r.client_name ?? null,
  day: r.day,
  shift: r.shift,
  notes: r.notes,
  status: r.status,
  series_id: r.series_id,
  serie: r.series_id ? { rule: r.serie_rule, end_date: r.serie_end_date } : null,
  created_by: r.created_by,
  updated_at: r.updated_at,
});

const ORDEM_TURNO = `CASE v.shift WHEN 'manha' THEN 0 WHEN 'tarde' THEN 1 ELSE 2 END`;

export function buscarVisita(id) {
  const r = db.prepare(`${SELECT} WHERE v.id = ?`).get(id);
  return r ? publica(r) : null;
}

function visitaVisivel(pessoa, id) {
  const v = buscarVisita(id);
  if (!v || (!ehCeo(pessoa) && v.user_id !== pessoa.id)) throw new ErroHttp(404, 'Visita não encontrada.');
  return v;
}

export function listarVisitas(pessoa, { de, ate, pessoaId } = {}) {
  if (!dataValida(de) || !dataValida(ate) || ate < de) throw new ErroHttp(400, 'Período inválido.');
  if (somarDias(de, 100) < ate) throw new ErroHttp(400, 'Peça no máximo 100 dias por vez.');
  estenderRepeticoes(ate < somarDias(hoje(), LIMITE_FUTURO) ? ate : somarDias(hoje(), LIMITE_FUTURO));
  const filtroPessoa = ehCeo(pessoa) ? (pessoaId && pessoaId !== 'todos' ? String(pessoaId) : null) : pessoa.id;
  const rows = db
    .prepare(
      `${SELECT} WHERE v.day BETWEEN ? AND ? ${filtroPessoa ? 'AND v.user_id = ?' : ''}
       ORDER BY v.day, ${ORDEM_TURNO}, c.name COLLATE NOCASE`,
    )
    .all(...[de, ate, ...(filtroPessoa ? [filtroPessoa] : [])]);
  return rows.map(publica);
}

// ─── Validação ──────────────────────────────────────────────────────────────
function conferirGestor(pessoa, userId) {
  const alvo = String(userId || pessoa.id);
  if (!ehCeo(pessoa) && alvo !== pessoa.id) throw new ErroHttp(403, 'Só o Diretor marca visita para outra pessoa.');
  const u = db.prepare('SELECT id, active FROM users WHERE id = ?').get(alvo);
  if (!u || !u.active) throw new ErroHttp(400, 'Pessoa não encontrada ou desativada.');
  return alvo;
}

function conferirCliente(clientId) {
  if (!clientId) throw new ErroHttp(400, 'Informe o cliente / loja da visita.');
  const c = db.prepare('SELECT id FROM clients WHERE id = ?').get(String(clientId));
  if (!c) throw new ErroHttp(400, 'Cliente não encontrado.');
  return c.id;
}

function conferirTurno(t) {
  if (!TURNOS.includes(t)) throw new ErroHttp(400, 'Turno inválido (manhã, tarde ou noite).');
  return t;
}

function conferirDia(d, nome = 'Data da visita') {
  if (!dataValida(d)) throw new ErroHttp(400, `${nome} inválida.`);
  return d;
}

const avisar = (ids) => {
  for (const id of ids) eventos.emit('visita:mudou', { id });
};

// ─── Gravação ───────────────────────────────────────────────────────────────
function inserirVisita({ user_id, client_id, day, shift, notes, series_id, created_by }) {
  const id = novoId();
  const agora = agoraIso();
  db.prepare(
    `INSERT INTO visits (id, user_id, client_id, day, shift, notes, status, series_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'planned', ?, ?, ?, ?)`,
  ).run(id, user_id, client_id, day, shift, notes ?? null, series_id ?? null, created_by, agora, agora);
  return id;
}

/** Grava as visitas das repetições até a data (inclusive). Devolve os ids criados. */
export function estenderRepeticoes(ate) {
  const series = db
    .prepare('SELECT * FROM visit_series WHERE generated_until < ? AND (end_date IS NULL OR generated_until < end_date)')
    .all(ate);
  if (!series.length) return [];
  const criadas = emTransacao(() => {
    const ids = [];
    for (const s of series) {
      const limite = s.end_date && s.end_date < ate ? s.end_date : ate;
      for (const d of datasDaRepeticao(s, somarDias(s.generated_until, 1), limite)) {
        ids.push(inserirVisita({ ...s, day: d, series_id: s.id }));
      }
      db.prepare('UPDATE visit_series SET generated_until = ? WHERE id = ?').run(limite, s.id);
    }
    return ids;
  });
  avisar(criadas);
  return criadas;
}

export function criarVisita(pessoa, entrada) {
  const userId = conferirGestor(pessoa, entrada.user_id);
  const clientId = conferirCliente(entrada.client_id);
  const day = conferirDia(entrada.day);
  const shift = conferirTurno(entrada.shift);
  const notes = textoLimpo(entrada.notes, 500);
  const repetir = entrada.repetir && entrada.repetir !== 'nao' ? String(entrada.repetir) : null;
  if (repetir && !REGRAS.includes(repetir)) throw new ErroHttp(400, 'Repetição inválida.');
  const ate = entrada.ate ? conferirDia(entrada.ate, 'Data final da repetição') : null;
  if (ate && ate < day) throw new ErroHttp(400, 'A repetição precisa terminar depois da primeira visita.');

  const registrar = (visitId, extra = {}) =>
    registrarAtividade({
      autorId: pessoa.id,
      entity: 'visit',
      entityId: visitId,
      ownerId: userId,
      clientId,
      kind: 'created',
      meta: { cliente: nomeDoCliente(clientId), day, shift, ...extra },
    });

  if (!repetir) {
    const id = emTransacao(() => {
      const novo = inserirVisita({ user_id: userId, client_id: clientId, day, shift, notes, created_by: pessoa.id });
      registrar(novo);
      return novo;
    });
    avisar([id]);
    return { visita: buscarVisita(id), criadas: 1 };
  }

  const serieId = novoId();
  db.prepare(
    `INSERT INTO visit_series (id, user_id, client_id, shift, notes, rule, start_date, end_date, generated_until, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(serieId, userId, clientId, shift, notes, repetir, day, ate, somarDias(day, -1), pessoa.id, agoraIso());
  const base = day > hoje() ? day : hoje();
  estenderRepeticoes(somarDias(base, HORIZONTE_DIAS));
  const daSerie = db.prepare('SELECT id FROM visits WHERE series_id = ? ORDER BY day').all(serieId);
  registrar(daSerie[0]?.id ?? null, { repetir: NOME_REGRA[repetir], total: daSerie.length });
  return { visita: daSerie.length ? buscarVisita(daSerie[0].id) : null, criadas: daSerie.length };
}

/**
 * Muda uma visita. Com aplicarNasProximas, cliente, turno, observação e gestor mudam também na
 * repetição e nas próximas visitas dela ainda não feitas (a data muda só nesta).
 */
export function atualizarVisita(pessoa, id, entrada) {
  const antes = visitaVisivel(pessoa, id);
  const c = {};
  if (entrada.user_id !== undefined && entrada.user_id !== antes.user_id) c.user_id = conferirGestor(pessoa, entrada.user_id);
  if (entrada.client_id !== undefined) c.client_id = conferirCliente(entrada.client_id);
  if (entrada.day !== undefined) c.day = conferirDia(entrada.day);
  if (entrada.shift !== undefined) c.shift = conferirTurno(entrada.shift);
  if (entrada.notes !== undefined) c.notes = textoLimpo(entrada.notes, 500);
  if (entrada.status !== undefined) {
    if (!STATUS.includes(entrada.status)) throw new ErroHttp(400, 'Situação inválida.');
    c.status = entrada.status;
  }
  // Registro: o que mudou (comparado com antes) e a situação, separados
  const mudancas = {};
  if (c.day !== undefined && c.day !== antes.day) mudancas.day = [antes.day, c.day];
  if (c.shift !== undefined && c.shift !== antes.shift) mudancas.shift = [antes.shift, c.shift];
  if (c.client_id !== undefined && c.client_id !== antes.client_id) mudancas.client = [antes.client_name, nomeDoCliente(c.client_id)];
  if (c.notes !== undefined && (c.notes ?? null) !== (antes.notes ?? null)) mudancas.notes = [antes.notes, c.notes];
  if (c.user_id !== undefined && c.user_id !== antes.user_id) mudancas.user = [antes.user_id, c.user_id];
  const ref = { cliente: antes.client_name, day: antes.day, shift: antes.shift };
  const base = { autorId: pessoa.id, entity: 'visit', entityId: id, ownerId: c.user_id ?? antes.user_id, clientId: c.client_id ?? antes.client_id };

  const mudadas = emTransacao(() => {
    const ids = [id];
    if (Object.keys(c).length) {
      const campos = Object.keys(c);
      db.prepare(`UPDATE visits SET ${campos.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(
        ...campos.map((k) => c[k]),
        agoraIso(),
        id,
      );
    }
    if (entrada.aplicarNasProximas && antes.series_id) {
      const daSerie = ['user_id', 'client_id', 'shift', 'notes'].filter((k) => k in c);
      if (daSerie.length) {
        db.prepare(`UPDATE visit_series SET ${daSerie.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
          ...daSerie.map((k) => c[k]),
          antes.series_id,
        );
        const proximas = db
          .prepare(`SELECT id FROM visits WHERE series_id = ? AND day > ? AND status = 'planned'`)
          .all(antes.series_id, antes.day)
          .map((r) => r.id);
        const sql = db.prepare(`UPDATE visits SET ${daSerie.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`);
        for (const pid of proximas) sql.run(...daSerie.map((k) => c[k]), agoraIso(), pid);
        ids.push(...proximas);
      }
    }
    if (Object.keys(mudancas).length) {
      registrarAtividade({ ...base, kind: 'changed', meta: { ...ref, mudancas, proximas: ids.length - 1 } });
    }
    if (c.status !== undefined && c.status !== antes.status) {
      registrarAtividade({ ...base, kind: 'status', meta: { cliente: nomeDoCliente(base.clientId), day: c.day ?? antes.day, shift: c.shift ?? antes.shift, de: antes.status, para: c.status } });
    }
    return ids;
  });
  avisar(mudadas);
  return buscarVisita(id);
}

/** Exclui só esta visita, ou esta e as próximas da repetição (que então para aqui). */
export function excluirVisita(pessoa, id, { proximas = false } = {}) {
  const v = visitaVisivel(pessoa, id);
  const apagadas = emTransacao(() => {
    let ids = [id];
    if (proximas && v.series_id) {
      ids = db
        .prepare(`SELECT id FROM visits WHERE series_id = ? AND (id = ? OR (day > ? AND status = 'planned'))`)
        .all(v.series_id, id, v.day)
        .map((r) => r.id);
      db.prepare('UPDATE visit_series SET end_date = ?, generated_until = ? WHERE id = ?').run(
        somarDias(v.day, -1),
        somarDias(v.day, -1),
        v.series_id,
      );
    }
    const del = db.prepare('DELETE FROM visits WHERE id = ?');
    for (const x of ids) del.run(x);
    registrarAtividade({
      autorId: pessoa.id,
      entity: 'visit',
      entityId: id,
      ownerId: v.user_id,
      clientId: v.client_id,
      kind: 'deleted',
      meta: { cliente: v.client_name, day: v.day, shift: v.shift, total: ids.length },
    });
    return ids;
  });
  avisar(apagadas);
  return { apagadas: apagadas.length };
}

// ─── Importar da planilha ───────────────────────────────────────────────────
// A pessoa copia as linhas da aba "Agenda de Visita" (Ctrl+C no Google Planilhas) e cola aqui.
// Cada linha: DATA, DIA, MANHÃ, TARDE, NOITE e uma coluna extra (observação). As colunas são
// achadas pelo cabeçalho quando ele vem junto; sem cabeçalho, vale a ordem acima.

function dataDaPlanilha(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const ymd = `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return dataValida(ymd) ? ymd : null;
}

/** "Pizzaria X — loja" → Pizzaria X (obs.: loja); "A + B (a partir das 17h)" → A e B com a obs. */
export function lerCelula(celula) {
  let texto = String(celula || '').trim();
  if (!texto) return [];
  const obsGeral = [];
  const fim = texto.match(/\s*\(([^()]+)\)\s*$/);
  if (fim && /\s\+\s/.test(texto)) {
    obsGeral.push(fim[1].trim());
    texto = texto.slice(0, fim.index).trim();
  }
  return texto
    .split(/\s+\+\s+/)
    .map((parte) => {
      let nome = parte.trim();
      const obs = [];
      const par = nome.match(/\s*\(([^()]+)\)\s*$/);
      if (par) {
        obs.push(par[1].trim());
        nome = nome.slice(0, par.index).trim();
      }
      const traco = nome.split(/\s+[—–-]\s+/);
      if (traco.length > 1) {
        obs.unshift(traco.slice(1).join(' - ').trim());
        nome = traco[0].trim();
      }
      return { cliente: nome, obs: [...obs, ...obsGeral].filter(Boolean).join('; ') };
    })
    .filter((x) => x.cliente);
}

export function lerPlanilha(texto) {
  const linhas = String(texto || '')
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => l.trim());
  let col = { data: 0, manha: 2, tarde: 3, noite: 4, extra: 5 };
  let rotuloExtra = '';
  const itens = [];
  let comTab = false;
  for (const linha of linhas) {
    const cel = linha.split('\t');
    if (cel.length > 1) comTab = true;
    const chaves = cel.map((c) => semAcento(c).replace(/[^a-z ]/g, '').trim());
    if (chaves.includes('data') && chaves.some((k) => k === 'manha' || k === 'tarde' || k === 'noite')) {
      const achar = (k) => chaves.findIndex((x) => x === k);
      col = { data: achar('data'), manha: achar('manha'), tarde: achar('tarde'), noite: achar('noite'), extra: -1 };
      const ultimaTurno = Math.max(col.manha, col.tarde, col.noite);
      const extra = cel.findIndex((c, i) => i > ultimaTurno && c.trim());
      col.extra = extra;
      rotuloExtra = extra >= 0 ? cel[extra].trim() : '';
      continue;
    }
    const day = dataDaPlanilha(cel[col.data]);
    if (!day) continue;
    const doDia = [];
    for (const shift of TURNOS) {
      if (col[shift] < 0) continue;
      for (const x of lerCelula(cel[col[shift]])) doDia.push({ day, shift, cliente: x.cliente, notes: x.obs });
    }
    const extra = col.extra >= 0 ? String(cel[col.extra] || '').trim() : '';
    if (extra && doDia.length) {
      const ultima = doDia[doDia.length - 1];
      // Coluna de observação entra como está; outra coluna (ex.: "Loja da noite") leva o nome dela na frente
      const generica = /^(obs|observacao|observacoes|nota|notas)$/.test(semAcento(rotuloExtra).replace(/[^a-z]/g, ''));
      const nota = rotuloExtra && !generica ? `${rotuloExtra[0]}${rotuloExtra.slice(1).toLowerCase()}: ${extra}` : extra;
      ultima.notes = [ultima.notes, nota].filter(Boolean).join('; ');
    }
    itens.push(...doDia);
  }
  if (!comTab && linhas.length) throw new ErroHttp(400, 'Copie as células direto da planilha (selecione as linhas e Ctrl+C) e cole aqui.');
  return itens;
}

/**
 * Prévia (simular) ou gravação das visitas coladas da planilha. Pula datas passadas (a partir de
 * desde, padrão hoje) e visitas que já existem (mesma pessoa, dia, turno e cliente).
 */
export function importarVisitas(pessoa, { user_id, texto, desde, simular = true }) {
  const userId = conferirGestor(pessoa, user_id);
  const inicio = desde ? conferirDia(desde, 'Data inicial') : hoje();
  if (String(texto || '').length > 200_000) throw new ErroHttp(400, 'Texto grande demais.');
  // Cliente da planilha casa com o cadastrado mesmo com acento, apóstrofo ou maiúscula diferente
  // ("Joe's" = "Joes"). Os ativos têm preferência.
  const chave = (s) => semAcento(s).replace(/[^a-z0-9]/g, '');
  const cadastrados = new Map();
  for (const c of db.prepare('SELECT id, name, active FROM clients ORDER BY active').all()) cadastrados.set(chave(c.name), c);
  const itens = lerPlanilha(texto).map((it) => ({ ...it, cliente: cadastrados.get(chave(it.cliente))?.name ?? it.cliente }));
  const idDoCliente = (nome) => cadastrados.get(chave(nome))?.id ?? null;
  const existe = db.prepare(
    `SELECT 1 FROM visits v JOIN clients c ON c.id = v.client_id
     WHERE v.user_id = ? AND v.day = ? AND v.shift = ? AND c.name = ?`,
  );
  const novas = [];
  let passadas = 0;
  let repetidas = 0;
  const vistas = new Set();
  for (const it of itens) {
    if (ehNomeReservado(it.cliente)) continue;
    if (it.day < inicio) {
      passadas++;
      continue;
    }
    const k = `${it.day}|${it.shift}|${chave(it.cliente)}`;
    if (vistas.has(k) || existe.get(userId, it.day, it.shift, it.cliente)) {
      repetidas++;
      continue;
    }
    vistas.add(k);
    novas.push(it);
  }
  const clientesNovos = [...new Set(novas.map((n) => n.cliente))].filter((n) => !idDoCliente(n)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const resumo = { lidas: itens.length, novas, passadas, repetidas, clientesNovos };
  if (simular || !novas.length) return { ...resumo, gravadas: 0 };

  const ids = emTransacao(() => {
    registrarAtividade({
      autorId: pessoa.id,
      entity: 'visit',
      ownerId: userId,
      kind: 'imported',
      meta: { total: novas.length, de: novas.reduce((a, n) => (n.day < a ? n.day : a), novas[0].day), ate: novas.reduce((a, n) => (n.day > a ? n.day : a), novas[0].day) },
    });
    return novas.map((n) =>
      inserirVisita({
        user_id: userId,
        // n.cliente já vem com o nome cadastrado quando existe; clientePorNome reativa se estava desativado
        client_id: clientePorNome(n.cliente).id,
        day: n.day,
        shift: n.shift,
        notes: textoLimpo(n.notes, 500),
        created_by: pessoa.id,
      }),
    );
  });
  avisar(ids);
  return { ...resumo, gravadas: ids.length };
}

// ─── Horizonte das repetições anda sozinho ──────────────────────────────────
export function iniciarVisitas() {
  const estender = () => {
    try {
      estenderRepeticoes(somarDias(hoje(), HORIZONTE_DIAS));
    } catch (e) {
      console.warn('[visitas]', e?.message || e);
    }
  };
  estender();
  const timer = setInterval(estender, 6 * 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
