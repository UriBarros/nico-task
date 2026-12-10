// Avisos e cobranças pelo WhatsApp (Evolution Go, UAZAPI ou Evolution API). O número que
// manda os avisos é o mesmo que o fluxo do n8n atende: quando o gestor responde o aviso, a IA
// do n8n registra o andamento pela API v1. A conexão é feita em Ajustes (ou pelo .env).
// Sem conexão, nada é enviado.
import { db, lerAjuste, gravarAjuste, agoraIso } from './db.mjs';
import { conexaoAtual, enviarPelaConexao } from './conexao-whatsapp.mjs';
import { eventos, ErroHttp } from './comum.mjs';
import { hoje, horaAgora, diaDaSemana, dataCurta, inicioDoDia } from './datas.mjs';

export const LEMBRETES_PADRAO = {
  avisar_nova_tarefa: true,
  avisar_ceo_conclusao: true,
  avisar_ceo_tentativa_falha: false,
  manha_ativo: true,
  manha_hora: '08:00',
  fim_dia_ativo: true,
  fim_dia_hora: '18:00',
  dias: [1, 2, 3, 4, 5, 6],
};

const ROTULO_PRIORIDADE = { low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente' };

export function lerLembretes() {
  return { ...LEMBRETES_PADRAO, ...lerAjuste('lembretes', {}) };
}

export function gravarLembretes(entrada) {
  const atual = lerLembretes();
  const novo = { ...atual };
  for (const k of ['avisar_nova_tarefa', 'avisar_ceo_conclusao', 'avisar_ceo_tentativa_falha', 'manha_ativo', 'fim_dia_ativo']) {
    if (entrada[k] !== undefined) novo[k] = Boolean(entrada[k]);
  }
  for (const k of ['manha_hora', 'fim_dia_hora']) {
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
  gravarAjuste('lembretes', novo);
  return novo;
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
function enfileirar(numero, texto) {
  if (!numero || !whatsappConfigurado()) return;
  fila = fila
    .then(() => enviarTexto(numero, texto))
    .then(() => (process.env.NICO_WHATSAPP_FALSO === '1' ? null : new Promise((r) => setTimeout(r, 1200))))
    .catch(() => {});
}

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
  linhas.push('', `Código: #${t.seq}`, `Quando tiver novidade, responda aqui (ex.: "#${t.seq} feito" ou "#${t.seq} não consegui falar").`);
  return linhas.join('\n');
}

/** Resumo da manhã de uma pessoa: atrasadas, de hoje e em foco. null se não tem nada. */
export function textoResumoManha(p, base = hoje()) {
  const abertas = db
    .prepare(
      `SELECT seq, title, due_date, is_focus_today FROM tasks
       WHERE assignee_id = ? AND status <> 'done' AND parent_task_id IS NULL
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

/** Resumo do fim do dia para o CEO: placar por gestor e o que está atrasado. */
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
        "SELECT seq, title, due_date FROM tasks WHERE assignee_id = ? AND status <> 'done' AND due_date < ? ORDER BY due_date",
      )
      .all(g.id, base);
    const pendHoje = db
      .prepare("SELECT COUNT(*) AS n FROM tasks WHERE assignee_id = ? AND status <> 'done' AND due_date = ?")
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
    if (falhas) partes.push(`📵 ${falhas} sem conseguir falar`);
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
      enfileirar(criador.phone, `📵 ${autor.name} não conseguiu falar — #${tarefa.seq} *${tarefa.title}*${nota}`);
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

/** Confere a cada minuto se chegou a hora dos lembretes (janela de 3h, uma vez por dia). */
export function verificarLembretes(agora = new Date()) {
  if (!whatsappConfigurado()) return;
  const cfg = lerLembretes();
  if (!cfg.dias.includes(diaDaSemana(agora))) return;
  const dia = hoje(agora);
  const atual = minutos(horaAgora(agora));
  const naJanela = (hhmm) => atual >= minutos(hhmm) && atual < minutos(hhmm) + 180;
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
