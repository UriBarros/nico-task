// API v1: a porta do n8n (IA no WhatsApp). Autentica com token (Authorization: Bearer nt_...)
// e toda ação é feita EM NOME de quem mandou a mensagem, identificado pelo telefone. As regras
// são as mesmas do painel: gestor só mexe no que é dele, só o Diretor passa tarefa para os outros.
import express from 'express';
import { db, agoraIso } from './db.mjs';
import { hashToken, limitador } from './auth.mjs';
import { ErroHttp, normalizarTelefone } from './comum.mjs';
import { hoje, horaAgora, nomeDiaDaSemana, somarDias, dataCurta, interpretarData } from './datas.mjs';
import { pessoaPorTelefone, resolverPessoa } from './pessoas.mjs';
import {
  listarTarefas,
  criarTarefa,
  atualizarTarefa,
  tarefaPorReferencia,
  registrarAndamento,
  listarAndamento,
  listarChecklist,
} from './tarefas.mjs';
import { whatsappConfigurado, enviarTexto } from './whatsapp.mjs';
import { conexaoAtual, baixarMidiaPelaConexao } from './conexao-whatsapp.mjs';
import { clientePorNome } from './clientes.mjs';

// Diretor, Desenvolvedor (mesmo acesso do Diretor) ou Gestor
function nomeDoPapel(u) {
  if (u.role !== 'ceo') return 'Gestor';
  return u.cargo === 'desenvolvedor' ? 'Desenvolvedor' : 'Diretor';
}

const STATUS_PT = { inbox: 'Caixa de entrada', todo: 'A fazer', in_progress: 'Em andamento', waiting: 'Aguardando cliente', done: 'Concluída' };
// Aguardando cliente não conta como atrasada nem entra em "hoje"/"semana": a bola está com o cliente
const cobravel = (t) => t.status !== 'done' && t.status !== 'waiting';
const PRIORIDADE_PT = { none: 'Sem prioridade', low: 'Baixa', medium: 'Média', high: 'Alta', urgent: 'Urgente' };

const STATUS_DE = {
  caixa: 'inbox',
  caixa_de_entrada: 'inbox',
  inbox: 'inbox',
  a_fazer: 'todo',
  afazer: 'todo',
  todo: 'todo',
  pendente: 'todo',
  reaberta: 'todo',
  em_andamento: 'in_progress',
  andamento: 'in_progress',
  fazendo: 'in_progress',
  in_progress: 'in_progress',
  aguardando_cliente: 'waiting',
  aguardando: 'waiting',
  esperando_cliente: 'waiting',
  waiting: 'waiting',
  concluida: 'done',
  concluido: 'done',
  feita: 'done',
  feito: 'done',
  done: 'done',
};
const PRIORIDADE_DE = {
  nenhuma: 'none',
  sem: 'none',
  sem_prioridade: 'none',
  none: 'none',
  baixa: 'low',
  low: 'low',
  media: 'medium',
  medium: 'medium',
  alta: 'high',
  high: 'high',
  urgente: 'urgent',
  urgent: 'urgent',
};
const chave = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');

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

const nomes = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));

function resumida(t, mapa, base) {
  return {
    codigo: `#${t.seq}`,
    id: t.id,
    titulo: t.title,
    status: STATUS_PT[t.status],
    prioridade: PRIORIDADE_PT[t.priority],
    prazo: t.due_date ? dataCurta(t.due_date) : null,
    prazo_iso: t.due_date,
    atrasada: Boolean(t.due_date && t.due_date < base && cobravel(t)),
    responsavel: mapa.get(t.assignee_id) || null,
    cliente: t.client_name || null,
    criada_por: mapa.get(t.created_by) || null,
    tentativas: t.attempts,
    ultima_tentativa: t.last_attempt === 'ok' ? 'conseguiu falar' : t.last_attempt === 'fail' ? 'não conseguiu falar' : null,
    checklist: t.checklist_total ? `${t.checklist_done}/${t.checklist_total}` : null,
  };
}

function textoDaLista(lista, vazia) {
  if (!lista.length) return vazia;
  return lista
    .map((t) => {
      const extras = [t.cliente, t.responsavel, t.prazo ? `prazo ${t.prazo}${t.atrasada ? ' ⚠️ atrasada' : ''}` : null, t.status]
        .filter(Boolean)
        .join(' · ');
      return `${t.codigo} ${t.titulo} — ${extras}`;
    })
    .join('\n');
}

function filtrar(tarefas, filtro, base) {
  const abertas = tarefas.filter((t) => t.status !== 'done');
  const cobraveis = tarefas.filter(cobravel);
  switch (filtro) {
    case 'hoje':
      return cobraveis.filter((t) => (t.due_date && t.due_date <= base) || t.is_focus_today);
    case 'atrasadas':
      return cobraveis.filter((t) => t.due_date && t.due_date < base);
    case 'semana':
      return cobraveis.filter((t) => t.due_date && t.due_date <= somarDias(base, 7));
    case 'aguardando':
    case 'aguardando_cliente':
      return abertas.filter((t) => t.status === 'waiting');
    case 'caixa':
      return abertas.filter((t) => t.status === 'inbox');
    case 'concluidas_hoje':
      return tarefas.filter((t) => t.status === 'done' && t.completed_at && hoje(new Date(t.completed_at)) === base);
    case 'todas':
      return tarefas;
    case 'abertas':
    default:
      return abertas;
  }
}

function ordenar(lista) {
  return [...lista].sort((a, b) => {
    if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1;
    if (a.due_date && !b.due_date) return -1;
    if (!a.due_date && b.due_date) return 1;
    return a.position - b.position;
  });
}

function camposDaEntrada(b, { criando }) {
  const c = {};
  if (b.titulo !== undefined) c.title = b.titulo;
  else if (criando) c.title = b.title;
  if (b.notas !== undefined) c.notes = b.notas;
  if (b.prazo !== undefined) {
    if (b.prazo === null || b.prazo === '' || chave(b.prazo) === 'sem_prazo') c.due_date = null;
    else {
      const d = interpretarData(b.prazo);
      if (!d) throw new ErroHttp(400, `Não entendi o prazo "${b.prazo}". Use AAAA-MM-DD, DD/MM, "hoje" ou "amanhã".`);
      c.due_date = d;
    }
  }
  if (b.prioridade !== undefined && b.prioridade !== null && b.prioridade !== '') {
    const p = PRIORIDADE_DE[chave(b.prioridade)];
    if (!p) throw new ErroHttp(400, 'Prioridade deve ser: baixa, media, alta ou urgente.');
    c.priority = p;
  }
  if (b.responsavel !== undefined && b.responsavel !== null && b.responsavel !== '') {
    c.assignee_id = resolverPessoa(b.responsavel).id;
  }
  // Cliente / loja pelo nome: acha (ou cria) o cliente. "sem cliente" tira.
  if (b.cliente !== undefined && b.cliente !== null && b.cliente !== '') {
    c.client_id = chave(b.cliente) === 'sem_cliente' ? null : clientePorNome(b.cliente).id;
  }
  return c;
}

export function rotasApiV1() {
  const r = express.Router();
  r.use(limitador({ janelaMs: 60 * 1000, maximo: 300, chave: (req) => `api:${req.ip}` }));
  r.use(exigirToken);

  /** Tudo o que a IA precisa saber antes de responder: quem fala, a equipe, a data e o placar. */
  r.get('/contexto', (req, res) => {
    const base = hoje();
    const p = pessoaPorTelefone(req.query.telefone);
    const comum = { hoje: base, dia_semana: nomeDiaDaSemana(), hora: horaAgora(), whatsapp_avisos: whatsappConfigurado() };
    if (!p || !p.active) return res.json({ cadastrado: false, ...comum });
    const pessoa = { id: p.id, name: p.name, role: p.role };
    const tarefas = listarTarefas(pessoa);
    const minhas = tarefas.filter((t) => t.assignee_id === p.id && t.status !== 'done');
    const equipe = db
      .prepare('SELECT id, name, role, cargo FROM users WHERE active = 1 ORDER BY role = \'ceo\' DESC, name')
      .all()
      .map((u) => ({ id: u.id, nome: u.name, papel: nomeDoPapel(u) }));
    res.json({
      cadastrado: true,
      ...comum,
      pessoa: { id: p.id, nome: p.name, papel: nomeDoPapel(p) },
      equipe,
      resumo: {
        minhas_abertas: minhas.length,
        minhas_atrasadas: minhas.filter((t) => cobravel(t) && t.due_date && t.due_date < base).length,
        minhas_hoje: minhas.filter((t) => t.due_date === base).length,
        ...(p.role === 'ceo'
          ? {
              equipe_abertas: tarefas.filter((t) => t.status !== 'done').length,
              equipe_atrasadas: tarefas.filter((t) => cobravel(t) && t.due_date && t.due_date < base).length,
            }
          : {}),
      },
    });
  });

  r.get('/tarefas', (req, res) => {
    const quem = autor(req);
    const base = hoje();
    const filtro = chave(req.query.filtro || 'abertas');
    let tarefas = listarTarefas(quem, { diasConcluidas: 7 });
    if (req.query.responsavel) {
      const alvo = resolverPessoa(req.query.responsavel);
      tarefas = tarefas.filter((t) => t.assignee_id === alvo.id);
    } else if (quem.role !== 'ceo') {
      tarefas = tarefas.filter((t) => t.assignee_id === quem.id || t.created_by === quem.id);
    }
    // ?cliente=Mahalo: só as demandas desse cliente (parte do nome já serve)
    if (req.query.cliente) {
      const busca = chave(req.query.cliente);
      tarefas = tarefas.filter((t) => t.client_name && chave(t.client_name).includes(busca));
    }
    const mapa = nomes();
    const lista = ordenar(filtrar(tarefas, filtro, base)).slice(0, 50).map((t) => resumida(t, mapa, base));
    res.json({ total: lista.length, filtro, tarefas: lista, texto: textoDaLista(lista, 'Nenhuma tarefa nesse filtro.') });
  });

  r.get('/tarefas/:ref', (req, res) => {
    const quem = autor(req);
    const t = tarefaPorReferencia(quem, req.params.ref);
    const mapa = nomes();
    const andamento = listarAndamento(quem, t.id)
      .slice(0, 10)
      .map((e) => ({
        quando: e.created_at,
        quem: e.author_name,
        tipo: e.kind,
        resultado: e.outcome === 'ok' ? 'conseguiu' : e.outcome === 'fail' ? 'não conseguiu' : null,
        texto: e.body,
      }));
    res.json({
      tarefa: { ...resumida(t, mapa, hoje()), notas: t.notes },
      checklist: listarChecklist(quem, t.id).map((i) => ({ item: i.title, feito: i.is_done })),
      andamento,
    });
  });

  r.post('/tarefas', (req, res) => {
    const quem = autor(req);
    const c = camposDaEntrada(req.body || {}, { criando: true });
    // Tarefa passada para outra pessoa chega na caixa de entrada dela; a própria já vai para "A fazer".
    c.status = c.assignee_id && c.assignee_id !== quem.id ? 'inbox' : 'todo';
    const t = criarTarefa(quem, c, { source: 'whatsapp' });
    const mapa = nomes();
    const resp = resumida(t, mapa, hoje());
    const para = t.assignee_id === quem.id ? 'para você' : `para ${resp.responsavel}`;
    res.status(201).json({
      ok: true,
      tarefa: resp,
      mensagem: `Tarefa ${resp.codigo} criada ${para}${resp.prazo ? `, prazo ${resp.prazo}` : ''}.`,
    });
  });

  r.patch('/tarefas/:ref', (req, res) => {
    const quem = autor(req);
    const t = tarefaPorReferencia(quem, req.params.ref);
    const c = camposDaEntrada(req.body || {}, { criando: false });
    const depois = atualizarTarefa(quem, t.id, c, { source: 'whatsapp' });
    const resp = resumida(depois, nomes(), hoje());
    res.json({ ok: true, tarefa: resp, mensagem: `Tarefa ${resp.codigo} atualizada.` });
  });

  r.post('/tarefas/:ref/status', (req, res) => {
    const quem = autor(req);
    const t = tarefaPorReferencia(quem, req.params.ref);
    const status = STATUS_DE[chave(req.body?.status)];
    if (!status) throw new ErroHttp(400, 'Status deve ser: caixa, a_fazer, em_andamento, aguardando_cliente ou concluida.');
    const depois = atualizarTarefa(quem, t.id, { status }, { source: 'whatsapp' });
    const resp = resumida(depois, nomes(), hoje());
    res.json({ ok: true, tarefa: resp, mensagem: `Tarefa ${resp.codigo} agora está: ${resp.status}.` });
  });

  r.post('/tarefas/:ref/andamento', (req, res) => {
    const quem = autor(req);
    const t = tarefaPorReferencia(quem, req.params.ref);
    const b = req.body || {};
    const tipo = chave(b.tipo || (b.resultado ? 'tentativa' : 'comentario'));
    let entrada;
    if (tipo === 'tentativa') {
      const r2 = chave(b.resultado);
      const outcome = ['conseguiu', 'conseguiu_falar', 'ok', 'sim'].includes(r2)
        ? 'ok'
        : ['nao_conseguiu', 'nao_conseguiu_falar', 'fail', 'nao'].includes(r2)
          ? 'fail'
          : null;
      if (!outcome) throw new ErroHttp(400, 'Na tentativa, diga o resultado: conseguiu ou nao_conseguiu.');
      entrada = { kind: 'attempt', outcome, body: b.texto };
    } else if (tipo === 'comentario') {
      entrada = { kind: 'comment', body: b.texto };
    } else {
      throw new ErroHttp(400, 'Tipo deve ser: tentativa ou comentario.');
    }
    const { tarefa } = registrarAndamento(quem, t.id, entrada, { source: 'whatsapp' });
    const resp = resumida(tarefa, nomes(), hoje());
    res.status(201).json({ ok: true, tarefa: resp, mensagem: `Andamento registrado na tarefa ${resp.codigo}.` });
  });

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
