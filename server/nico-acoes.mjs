// O que o Nico (e o n8n, pela API v1) pode fazer com as tarefas, sempre EM NOME de quem está
// falando. As regras são as mesmas do painel: gestor só mexe no que é dele, só o Diretor passa
// tarefa para os outros. Cada função devolve dados prontos para a IA ler (em português).
import { db } from './db.mjs';
import { ErroHttp } from './comum.mjs';
import { hoje, horaAgora, nomeDiaDaSemana, somarDias, dataCurta, interpretarData } from './datas.mjs';
import { resolverPessoa } from './pessoas.mjs';
import {
  listarTarefas,
  criarTarefa,
  atualizarTarefa,
  tarefaPorReferencia,
  registrarAndamento,
  listarAndamento,
  listarChecklist,
} from './tarefas.mjs';
import { whatsappConfigurado } from './whatsapp.mjs';
import { clientePorNome, ehNomeReservado } from './clientes.mjs';

// Diretor, Desenvolvedor (mesmo acesso do Diretor) ou Gestor
export function nomeDoPapel(u) {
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
export const chave = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');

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
    ultima_tentativa: t.last_attempt === 'ok' ? 'resolveu' : t.last_attempt === 'fail' ? 'não resolveu' : null,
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
  // Cliente / loja pelo nome: acha (ou cria) o cliente. "sem cliente" ou "todos" tira.
  if (b.cliente !== undefined && b.cliente !== null && b.cliente !== '') {
    c.client_id = ehNomeReservado(b.cliente) ? null : clientePorNome(b.cliente).id;
  }
  return c;
}

/** Tudo o que a IA precisa saber antes de responder: quem fala, a equipe, a data e o placar. */
export function contextoDe(p) {
  const base = hoje();
  const comum = { hoje: base, dia_semana: nomeDiaDaSemana(), hora: horaAgora(), whatsapp_avisos: whatsappConfigurado() };
  if (!p || !p.active) return { cadastrado: false, ...comum };
  const pessoa = { id: p.id, name: p.name, role: p.role };
  const tarefas = listarTarefas(pessoa);
  const minhas = tarefas.filter((t) => t.assignee_id === p.id && t.status !== 'done');
  const equipe = db
    .prepare("SELECT id, name, role, cargo FROM users WHERE active = 1 ORDER BY role = 'ceo' DESC, name")
    .all()
    .map((u) => ({ id: u.id, nome: u.name, papel: nomeDoPapel(u) }));
  return {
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
  };
}

export function listarParaIA(quem, { filtro, responsavel, cliente } = {}) {
  const base = hoje();
  const f = chave(filtro || 'abertas');
  let tarefas = listarTarefas(quem, { diasConcluidas: 7 });
  if (responsavel) {
    const alvo = resolverPessoa(responsavel);
    tarefas = tarefas.filter((t) => t.assignee_id === alvo.id);
  } else if (quem.role !== 'ceo') {
    tarefas = tarefas.filter((t) => t.assignee_id === quem.id || t.created_by === quem.id);
  }
  // Só as demandas desse cliente (parte do nome já serve)
  if (cliente) {
    const busca = chave(cliente);
    tarefas = tarefas.filter((t) => t.client_name && chave(t.client_name).includes(busca));
  }
  const mapa = nomes();
  const lista = ordenar(filtrar(tarefas, f, base))
    .slice(0, 50)
    .map((t) => resumida(t, mapa, base));
  return { total: lista.length, filtro: f, tarefas: lista, texto: textoDaLista(lista, 'Nenhuma tarefa nesse filtro.') };
}

export function verParaIA(quem, ref) {
  const t = tarefaPorReferencia(quem, ref);
  const mapa = nomes();
  const andamento = listarAndamento(quem, t.id)
    .slice(0, 10)
    .map((e) => ({
      quando: e.created_at,
      quem: e.author_name,
      tipo: e.kind,
      resultado: e.outcome === 'ok' ? 'resolveu' : e.outcome === 'fail' ? 'não resolveu' : null,
      texto: e.body,
    }));
  return {
    tarefa: { ...resumida(t, mapa, hoje()), notas: t.notes },
    checklist: listarChecklist(quem, t.id).map((i) => ({ item: i.title, feito: i.is_done })),
    andamento,
  };
}

export function criarParaIA(quem, b = {}, { source = 'whatsapp' } = {}) {
  const c = camposDaEntrada(b, { criando: true });
  // Tarefa passada para outra pessoa chega na caixa de entrada dela; a própria já vai para "A fazer".
  c.status = c.assignee_id && c.assignee_id !== quem.id ? 'inbox' : 'todo';
  const t = criarTarefa(quem, c, { source });
  const resp = resumida(t, nomes(), hoje());
  const para = t.assignee_id === quem.id ? 'para você' : `para ${resp.responsavel}`;
  return { ok: true, tarefa: resp, mensagem: `Tarefa ${resp.codigo} criada ${para}${resp.prazo ? `, prazo ${resp.prazo}` : ''}.` };
}

export function atualizarParaIA(quem, ref, b = {}, { source = 'whatsapp' } = {}) {
  const t = tarefaPorReferencia(quem, ref);
  const c = camposDaEntrada(b, { criando: false });
  const depois = atualizarTarefa(quem, t.id, c, { source });
  const resp = resumida(depois, nomes(), hoje());
  return { ok: true, tarefa: resp, mensagem: `Tarefa ${resp.codigo} atualizada.` };
}

export function mudarStatusParaIA(quem, ref, statusTexto, { source = 'whatsapp' } = {}) {
  const t = tarefaPorReferencia(quem, ref);
  const status = STATUS_DE[chave(statusTexto)];
  if (!status) throw new ErroHttp(400, 'Status deve ser: caixa, a_fazer, em_andamento, aguardando_cliente ou concluida.');
  const depois = atualizarTarefa(quem, t.id, { status }, { source });
  const resp = resumida(depois, nomes(), hoje());
  return { ok: true, tarefa: resp, mensagem: `Tarefa ${resp.codigo} agora está: ${resp.status}.` };
}

export function andamentoParaIA(quem, ref, b = {}, { source = 'whatsapp' } = {}) {
  const t = tarefaPorReferencia(quem, ref);
  const tipo = chave(b.tipo || (b.resultado ? 'tentativa' : 'comentario'));
  let entrada;
  if (tipo === 'tentativa') {
    const r2 = chave(b.resultado);
    // "resolveu" conclui a tarefa. "conseguiu" (nome antigo, ainda usado pelo fluxo do n8n) só registra.
    const resolveu = ['resolveu', 'resolvido', 'resolvida', 'resolvi'].includes(r2);
    const outcome = resolveu || ['conseguiu', 'conseguiu_falar', 'ok', 'sim'].includes(r2)
      ? 'ok'
      : ['nao_resolveu', 'nao_resolvido', 'nao_resolvida', 'nao_resolvi', 'nao_conseguiu', 'nao_conseguiu_falar', 'fail', 'nao'].includes(r2)
        ? 'fail'
        : null;
    if (!outcome) throw new ErroHttp(400, 'Diga o resultado: resolveu ou nao_resolveu.');
    entrada = { kind: 'attempt', outcome, body: b.texto, concluir: resolveu };
  } else if (tipo === 'comentario') {
    entrada = { kind: 'comment', body: b.texto };
  } else {
    throw new ErroHttp(400, 'Tipo deve ser: tentativa ou comentario.');
  }
  const { tarefa } = registrarAndamento(quem, t.id, entrada, { source });
  const resp = resumida(tarefa, nomes(), hoje());
  return { ok: true, tarefa: resp, mensagem: `Andamento registrado na tarefa ${resp.codigo}.` };
}
