// Avisos e cobranças pelo WhatsApp (Evolution Go, UAZAPI ou Evolution API). O número que
// manda os avisos é o mesmo que a Ray atende: quando o gestor responde o aviso, a Ray
// (server/nico-whatsapp.mjs) registra o andamento. A conexão é feita em Ajustes (ou pelo .env).
// Sem conexão, nada é enviado.
import { db, lerAjuste, gravarAjuste, agoraIso } from './db.mjs';
import { conexaoAtual, enviarPelaConexao } from './conexao-whatsapp.mjs';
import { eventos, ErroHttp } from './comum.mjs';
import { hoje, horaAgora, diaDaSemana, dataCurta, inicioDoDia, somarDias } from './datas.mjs';

export const LEMBRETES_PADRAO = {
  avisar_nova_tarefa: true,
  avisar_ceo_conclusao: true,
  avisar_ceo_tentativa_falha: false,
  manha_ativo: true,
  manha_hora: '08:00',
  fim_dia_ativo: true,
  fim_dia_hora: '18:00',
  dias: [1, 2, 3, 4, 5, 6],
  // Cobrança semanal no grupo geral do WhatsApp (por padrão toda segunda às 08:00)
  semanal_ativo: false,
  semanal_dia: 1,
  semanal_hora: '08:00',
  grupo: '',
};

const ROTULO_PRIORIDADE = { low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente' };

export function lerLembretes() {
  return { ...LEMBRETES_PADRAO, ...lerAjuste('lembretes', {}) };
}

export function gravarLembretes(entrada) {
  const atual = lerLembretes();
  const novo = { ...atual };
  for (const k of ['avisar_nova_tarefa', 'avisar_ceo_conclusao', 'avisar_ceo_tentativa_falha', 'manha_ativo', 'fim_dia_ativo', 'semanal_ativo']) {
    if (entrada[k] !== undefined) novo[k] = Boolean(entrada[k]);
  }
  for (const k of ['manha_hora', 'fim_dia_hora', 'semanal_hora']) {
    if (entrada[k] === undefined) continue;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(entrada[k]))) throw new ErroHttp(400, 'Horário inválido (use HH:MM).');
    novo[k] = entrada[k];
  }
  if (entrada.dias !== undefined) {
    if (!Array.isArray(entrada.dias) || entrada.dias.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new ErroHttp(400, 'Dias inválidos.');
    }
    novo.dias = [...new Set(entrada.dias)].sort();
  }
  if (entrada.semanal_dia !== undefined) {
    if (!Number.isInteger(entrada.semanal_dia) || entrada.semanal_dia < 0 || entrada.semanal_dia > 6) {
      throw new ErroHttp(400, 'Dia da cobrança semanal inválido.');
    }
    novo.semanal_dia = entrada.semanal_dia;
  }
  if (entrada.grupo !== undefined) novo.grupo = normalizarGrupo(entrada.grupo);
  if (novo.semanal_ativo && !novo.grupo) throw new ErroHttp(400, 'Informe o ID do grupo do WhatsApp para ligar a cobrança semanal.');
  gravarAjuste('lembretes', novo);
  return novo;
}

/**
 * ID do grupo do WhatsApp: aceita "120363...@g.us" ou só os números (completa com @g.us).
 * Vazio desliga. Link de convite não serve: ele não diz qual é o ID do grupo.
 */
export function normalizarGrupo(valor) {
  const t = String(valor ?? '').trim();
  if (!t) return '';
  if (/chat\.whatsapp\.com/i.test(t)) {
    throw new ErroHttp(400, 'O link de convite não serve: use o ID do grupo (termina em @g.us), que aparece no painel do provedor.');
  }
  const m = t.match(/^(\d[\d-]{9,40})(@g\.us)?$/);
  if (!m) throw new ErroHttp(400, 'ID do grupo inválido. Ele tem só números e termina em @g.us (ex.: 120363012345678901@g.us).');
  return `${m[1]}@g.us`;
}

// ─── Envio ──────────────────────────────────────────────────────────────────
/** Nos testes (NICO_WHATSAPP_FALSO=1) as mensagens ficam aqui em vez de sair. */
export const enviadasEmTeste = [];

export function whatsappConfigurado() {
  if (process.env.NICO_WHATSAPP_FALSO === '1') return true;
  return Boolean(conexaoAtual());
}

export async function enviarTexto(numero, texto, opcoes = {}) {
  if (!numero) return { ok: false, motivo: 'sem_telefone' };
  if (process.env.NICO_WHATSAPP_FALSO === '1') {
    enviadasEmTeste.push({ numero, texto, ...(opcoes.atrasoMs ? { atrasoMs: opcoes.atrasoMs } : {}) });
    return { ok: true };
  }
  const conexao = conexaoAtual();
  if (!conexao) return { ok: false, motivo: 'nao_configurado' };
  const r = await enviarPelaConexao(conexao, numero, texto, opcoes);
  if (!r.ok) console.warn(`[whatsapp] envio falhou (${r.motivo}) para ...${String(numero).slice(-4)}`);
  return r;
}

// Fila: um envio por vez, com um respiro entre eles (evita rajada no número).
let fila = Promise.resolve();
function enfileirar(numero, texto, opcoes = {}) {
  if (!numero || !whatsappConfigurado()) return;
  fila = fila
    .then(() => enviarTexto(numero, texto, opcoes))
    .then(() => (process.env.NICO_WHATSAPP_FALSO === '1' ? null : new Promise((r) => setTimeout(r, 1200))))
    .catch(() => {});
}

/** Resposta da Ray: entra na mesma fila dos avisos (atrasoMs = "digitando..." no provedor). */
export const enfileirarResposta = (numero, texto, opcoes) => enfileirar(numero, texto, opcoes);

/** Espera a fila esvaziar (usado nos testes). */
export const filaVazia = () => fila;

// ─── Textos ─────────────────────────────────────────────────────────────────
const pessoa = (id) => db.prepare('SELECT id, name, role, phone, active FROM users WHERE id = ?').get(id);
const primeiroNome = (nome) => String(nome || '').split(/\s+/)[0];

function linhaTarefa(t, base) {
  const prazo = t.due_date ? ` (prazo ${dataCurta(t.due_date)})` : '';
  const atraso = t.due_date && t.due_date < base ? ' ⚠️' : '';
  return `• #${t.seq} ${t.title}${prazo}${atraso}`;
}

export function textoNovaTarefa(t, autor) {
  const linhas = [`📌 *Nova tarefa* — ${autor.name} passou para você:`, '', `*${t.title}*`];
  if (t.due_date) linhas.push(`Prazo: ${dataCurta(t.due_date)}`);
  if (ROTULO_PRIORIDADE[t.priority]) linhas.push(`Prioridade: ${ROTULO_PRIORIDADE[t.priority]}`);
  if (t.notes) linhas.push('', t.notes.slice(0, 500));
  linhas.push('', `Código: #${t.seq}`, `Quando tiver novidade, responda aqui (ex.: "#${t.seq} resolvi, ..." ou "#${t.seq} não resolvi, porque ...").`);
  return linhas.join('\n');
}

/** Resumo da manhã de uma pessoa: atrasadas, de hoje e em foco. null se não tem nada. */
export function textoResumoManha(p, base = hoje()) {
  const abertas = db
    .prepare(
      `SELECT seq, title, due_date, is_focus_today FROM tasks
       WHERE assignee_id = ? AND status NOT IN ('done', 'waiting') AND parent_task_id IS NULL
       ORDER BY due_date IS NULL, due_date, position`,
    )
    .all(p.id);
  const atrasadas = abertas.filter((t) => t.due_date && t.due_date < base);
  const deHoje = abertas.filter((t) => t.due_date === base || (t.is_focus_today && !(t.due_date && t.due_date < base)));
  if (!atrasadas.length && !deHoje.length) return null;
  const linhas = [`☀️ Bom dia, ${primeiroNome(p.name)}! Suas tarefas para hoje:`];
  if (atrasadas.length) linhas.push('', '🔴 *Atrasadas*', ...atrasadas.slice(0, 15).map((t) => linhaTarefa(t, base)));
  if (deHoje.length) linhas.push('', '📅 *Hoje*', ...deHoje.slice(0, 15).map((t) => linhaTarefa(t, base)));
  linhas.push('', 'Responda aqui com o andamento de cada uma.');
  return linhas.join('\n');
}

/** Resumo do fim do dia para o Diretor: placar por gestor e o que está atrasado. */
export function textoResumoFimDia(base = hoje()) {
  const gestores = db.prepare("SELECT id, name FROM users WHERE active = 1 AND role = 'gestor' ORDER BY name").all();
  if (!gestores.length) return null;
  const comecoDoDia = inicioDoDia(base);
  const linhas = [`📊 *Resumo do dia* — ${dataCurta(base)}`, ''];
  const atrasadasGerais = [];
  for (const g of gestores) {
    const feitas = db
      .prepare("SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ? AND status = 'done' AND completed_at >= ?")
      .get(g.id, comecoDoDia).n;
    const atrasadas = db
      .prepare(
        "SELECT seq, title, due_date FROM tasks WHERE assignee_id = ? AND status NOT IN ('done', 'waiting') AND due_date < ? ORDER BY due_date",
      )
      .all(g.id, base);
    const pendHoje = db
      .prepare("SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ? AND status NOT IN ('done', 'waiting') AND due_date = ?")
      .get(g.id, base).n;
    const falhas = db
      .prepare(
        `SELECT COUNT(*) AS n FROM task_events e JOIN tasks t ON t.id = e.task_id
         WHERE t.assignee_id = ? AND e.kind = 'attempt' AND e.outcome = 'fail' AND e.created_at >= ?`,
      )
      .get(g.id, comecoDoDia).n;
    const partes = [`✅ ${feitas} concluída${feitas === 1 ? '' : 's'}`];
    if (pendHoje) partes.push(`⏳ ${pendHoje} de hoje em aberto`);
    if (atrasadas.length) partes.push(`🔴 ${atrasadas.length} atrasada${atrasadas.length === 1 ? '' : 's'}`);
    if (falhas) partes.push(`⚠️ ${falhas} não resolvida${falhas === 1 ? '' : 's'}`);
    linhas.push(`*${g.name}*: ${partes.join(' · ')}`);
    for (const t of atrasadas) atrasadasGerais.push({ ...t, quem: primeiroNome(g.name) });
  }
  if (atrasadasGerais.length) {
    linhas.push('', '🔴 *Atrasadas*');
    for (const t of atrasadasGerais.slice(0, 12)) linhas.push(`• #${t.seq} ${t.title} — ${t.quem} (prazo ${dataCurta(t.due_date)})`);
    if (atrasadasGerais.length > 12) linhas.push(`… e mais ${atrasadasGerais.length - 12}.`);
  }
  return linhas.join('\n');
}

/**
 * Cobrança semanal para o grupo geral: por gestor, o que ficou atrasado, o que vence na semana
 * e quanto foi concluído nos últimos 7 dias. null se não há gestores.
 */
export function textoCobrancaSemanal(base = hoje()) {
  const gestores = db.prepare("SELECT id, name FROM users WHERE active = 1 AND role = 'gestor' ORDER BY name").all();
  if (!gestores.length) return null;
  const fimSemana = somarDias(base, 6);
  const desde = inicioDoDia(somarDias(base, -7));
  const linhas = [`📋 *Cobrança da semana* — ${dataCurta(base)} a ${dataCurta(fimSemana)}`, ''];
  let algumaPendencia = false;
  for (const g of gestores) {
    const feitas = db
      .prepare("SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ? AND status = 'done' AND completed_at >= ? AND parent_task_id IS NULL")
      .get(g.id, desde).n;
    const abertas = db
      .prepare(
        `SELECT seq, title, due_date FROM tasks
         WHERE assignee_id = ? AND status NOT IN ('done', 'waiting') AND parent_task_id IS NULL AND due_date IS NOT NULL AND due_date <= ?
         ORDER BY due_date, position`,
      )
      .all(g.id, fimSemana);
    const atrasadas = abertas.filter((t) => t.due_date < base);
    const daSemana = abertas.filter((t) => t.due_date >= base);
    const partes = [`✅ ${feitas} concluída${feitas === 1 ? '' : 's'} na semana passada`];
    if (atrasadas.length) partes.push(`🔴 ${atrasadas.length} atrasada${atrasadas.length === 1 ? '' : 's'}`);
    if (daSemana.length) partes.push(`📅 ${daSemana.length} para esta semana`);
    linhas.push(`*${g.name}*`, partes.join(' · '));
    for (const t of atrasadas.slice(0, 8)) linhas.push(`  🔴 #${t.seq} ${t.title} (prazo ${dataCurta(t.due_date)})`);
    if (atrasadas.length > 8) linhas.push(`  … e mais ${atrasadas.length - 8} atrasada${atrasadas.length - 8 === 1 ? '' : 's'}.`);
    for (const t of daSemana.slice(0, 8)) linhas.push(`  📅 #${t.seq} ${t.title} (${dataCurta(t.due_date)})`);
    if (daSemana.length > 8) linhas.push(`  … e mais ${daSemana.length - 8} para a semana.`);
    if (!atrasadas.length && !daSemana.length) linhas.push('  Nada pendente com prazo nesta semana. 👏');
    else algumaPendencia = true;
    linhas.push('');
  }
  linhas.push(
    algumaPendencia
      ? 'Respondam no privado com o andamento de cada uma (ex.: "#12 feito"). Vamos revisar na reunião de alinhamento.'
      : 'Tudo em dia. Bora manter! 🚀',
  );
  return linhas.join('\n');
}

// ─── Ouvintes dos eventos do domínio ────────────────────────────────────────
export function ligarAvisos() {
  eventos.on('tarefa:criada', ({ tarefa, autor }) => {
    const cfg = lerLembretes();
    if (!cfg.avisar_nova_tarefa || tarefa.assignee_id === autor.id) return;
    const dest = pessoa(tarefa.assignee_id);
    if (dest?.active && dest.phone) enfileirar(dest.phone, textoNovaTarefa(tarefa, autor));
  });

  eventos.on('tarefa:atualizada', ({ antes, depois, autor }) => {
    const cfg = lerLembretes();
    if (cfg.avisar_nova_tarefa && antes.assignee_id !== depois.assignee_id && depois.assignee_id !== autor.id) {
      const dest = pessoa(depois.assignee_id);
      if (dest?.active && dest.phone) enfileirar(dest.phone, textoNovaTarefa(depois, autor));
    }
    if (cfg.avisar_ceo_conclusao && antes.status !== 'done' && depois.status === 'done' && depois.created_by !== autor.id) {
      const criador = pessoa(depois.created_by);
      if (criador?.active && criador.phone && criador.role === 'ceo') {
        enfileirar(criador.phone, `✅ ${autor.name} concluiu a tarefa #${depois.seq}: *${depois.title}*`);
      }
    }
  });

  eventos.on('tarefa:andamento', ({ tarefa, autor, kind, outcome, body }) => {
    const cfg = lerLembretes();
    if (!cfg.avisar_ceo_tentativa_falha || kind !== 'attempt' || outcome !== 'fail') return;
    if (tarefa.created_by === autor.id) return;
    const criador = pessoa(tarefa.created_by);
    if (criador?.active && criador.phone && criador.role === 'ceo') {
      const nota = body ? `\n“${body.slice(0, 300)}”` : '';
      enfileirar(criador.phone, `⚠️ ${autor.name} não resolveu — #${tarefa.seq} *${tarefa.title}*${nota}`);
    }
  });
}

// ─── Lembretes diários ──────────────────────────────────────────────────────
const minutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Marca o lembrete como enviado; devolve false se já tinha sido. */
function marcarEnvio(kind, dia) {
  const r = db.prepare('INSERT OR IGNORE INTO sent_reminders (kind, day, sent_at) VALUES (?, ?, ?)').run(kind, dia, agoraIso());
  return r.changes > 0;
}

export function enviarResumosManha(base = hoje()) {
  const pessoas = db.prepare('SELECT id, name, phone FROM users WHERE active = 1 AND phone IS NOT NULL').all();
  let n = 0;
  for (const p of pessoas) {
    const texto = textoResumoManha(p, base);
    if (texto) {
      enfileirar(p.phone, texto);
      n++;
    }
  }
  return n;
}

export function enviarResumoFimDia(base = hoje()) {
  const texto = textoResumoFimDia(base);
  if (!texto) return 0;
  const ceos = db.prepare("SELECT phone FROM users WHERE active = 1 AND role = 'ceo' AND phone IS NOT NULL").all();
  for (const c of ceos) enfileirar(c.phone, texto);
  return ceos.length;
}

export function enviarCobrancaSemanal(base = hoje()) {
  const cfg = lerLembretes();
  if (!cfg.grupo) return 0;
  const texto = textoCobrancaSemanal(base);
  if (!texto) return 0;
  enfileirar(cfg.grupo, texto);
  return 1;
}

/** Confere a cada minuto se chegou a hora dos lembretes (janela de 3h, uma vez por dia). */
export function verificarLembretes(agora = new Date()) {
  if (!whatsappConfigurado()) return;
  const cfg = lerLembretes();
  const dia = hoje(agora);
  const atual = minutos(horaAgora(agora));
  const naJanela = (hhmm) => atual >= minutos(hhmm) && atual < minutos(hhmm) + 180;
  // A cobrança semanal tem o próprio dia; não depende dos dias dos resumos diários.
  if (cfg.semanal_ativo && cfg.grupo && diaDaSemana(agora) === cfg.semanal_dia && naJanela(cfg.semanal_hora) && marcarEnvio('semanal', dia)) {
    enviarCobrancaSemanal(dia);
  }
  if (!cfg.dias.includes(diaDaSemana(agora))) return;
  if (cfg.manha_ativo && naJanela(cfg.manha_hora) && marcarEnvio('manha', dia)) enviarResumosManha(dia);
  if (cfg.fim_dia_ativo && naJanela(cfg.fim_dia_hora) && marcarEnvio('fim_dia', dia)) enviarResumoFimDia(dia);
}

export function iniciarAgendador() {
  const timer = setInterval(() => {
    try {
      verificarLembretes();
    } catch (e) {
      console.warn('[lembretes]', e?.message || e);
    }
  }, 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
