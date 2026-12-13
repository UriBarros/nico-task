import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Flame,
  MessageCircle,
  Plus,
  Sun,
  Trash2,
  UserRound,
  X,
  XCircle,
  Store,
} from 'lucide-react';
import type { Andamento, Eu, ItemChecklist, Pessoa, Status, Tarefa } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { aplicarTarefaDoServidor, atualizarTarefa, excluirTarefa, nomeDe, podeExcluir, useEstado } from '../lib/store';
import { fecharTarefa, useUi } from '../lib/ui';
import { toast } from '../lib/toast';
import { STATUS_LABELS, STATUS_ORDEM, primeiroNome } from '../lib/rotulos';
import { dataCurta, quandoFoi } from '../lib/datas';
import { Avatar, CampoCliente, PopoverData, PopoverPrioridade } from './Kit';
import { CheckConclusao } from './TaskRow';

export function TaskDrawer() {
  const { tarefaAberta } = useUi();
  const { tarefas, eu, pessoas } = useEstado();
  if (!tarefaAberta || !eu) return null;
  const t = tarefas.find((x) => x.id === tarefaAberta);
  return createPortal(
    <div className="drawer-fundo" onMouseDown={(e) => e.target === e.currentTarget && fecharTarefa()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Detalhes da tarefa">
        {t ? (
          <Painel key={t.id} t={t} eu={eu} pessoas={pessoas} />
        ) : (
          <div className="drawer-vazio">
            <p>Essa tarefa não está mais disponível.</p>
            <button type="button" className="btn" onClick={fecharTarefa}>
              Fechar
            </button>
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}

interface Detalhes {
  checklist: ItemChecklist[];
  andamento: Andamento[];
}

function Painel({ t, eu, pessoas }: { t: Tarefa; eu: Eu; pessoas: Pessoa[] }) {
  const [detalhes, setDetalhes] = useState<Detalhes | null>(null);
  const [titulo, setTitulo] = useState(t.title);
  const [notas, setNotas] = useState(t.notes ?? '');
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const d = await api.get<Detalhes & { tarefa: Tarefa }>(`/api/tarefas/${t.id}/detalhes`);
      if (n === pedido.current) setDetalhes({ checklist: d.checklist, andamento: d.andamento });
    } catch (e) {
      if (n === pedido.current) toast.erro(mensagemDeErro(e));
    }
  }, [t.id]);

  // Recarrega o andamento quando a tarefa muda (status, prazo, responsável geram registro)
  useEffect(() => {
    void carregar();
  }, [carregar, t.updated_at]);

  // Título e notas acompanham mudanças vindas de fora (ex.: WhatsApp), sem atropelar a digitação
  const editandoTitulo = useRef(false);
  const editandoNotas = useRef(false);
  useEffect(() => {
    if (!editandoTitulo.current) setTitulo(t.title);
  }, [t.title]);
  useEffect(() => {
    if (!editandoNotas.current) setNotas(t.notes ?? '');
  }, [t.notes]);

  const salvarTitulo = () => {
    editandoTitulo.current = false;
    const novo = titulo.trim();
    if (!novo) setTitulo(t.title);
    else if (novo !== t.title) void atualizarTarefa(t.id, { title: novo });
  };
  const salvarNotas = () => {
    editandoNotas.current = false;
    const novo = notas.trim() || null;
    if (novo !== (t.notes ?? null)) void atualizarTarefa(t.id, { notes: novo }, { aviso: 'Notas salvas' });
  };

  const ehCeo = eu.role === 'ceo';
  const ativos = pessoas.filter((p) => p.active || p.id === t.assignee_id);

  return (
    <>
      <header className="drawer-cabeca">
        <div className="drawer-cabeca-esq">
          <CheckConclusao t={t} />
          <span className="task-seq">#{t.seq}</span>
          {t.source === 'whatsapp' && (
            <span className="selo selo-whats-txt">
              <MessageCircle size={12} /> via WhatsApp
            </span>
          )}
        </div>
        <button type="button" className="icone-btn" onClick={fecharTarefa} aria-label="Fechar (Esc)" title="Fechar (Esc)">
          <X size={18} />
        </button>
      </header>

      <div className="drawer-corpo">
        <textarea
          className={`drawer-titulo ${t.status === 'done' ? 'feita' : ''}`}
          value={titulo}
          rows={1}
          maxLength={300}
          aria-label="Título da tarefa"
          onFocus={() => (editandoTitulo.current = true)}
          onChange={(e) => setTitulo(e.target.value.replace(/\n/g, ' '))}
          onBlur={salvarTitulo}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
        />

        <dl className="drawer-campos">
          <dt>
            <CircleDot size={14} /> Status
          </dt>
          <dd>
            <select
              className="select select-p"
              value={t.status}
              onChange={(e) => void atualizarTarefa(t.id, { status: e.target.value as Status })}
            >
              {STATUS_ORDEM.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </dd>

          <dt>
            <UserRound size={14} /> Responsável
          </dt>
          <dd>
            {ehCeo ? (
              <select
                className="select select-p"
                value={t.assignee_id}
                onChange={(e) => {
                  const p = pessoas.find((x) => x.id === e.target.value);
                  void atualizarTarefa(t.id, { assignee_id: e.target.value }, { aviso: p ? `Passada para ${p.name}` : undefined });
                }}
              >
                {ativos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === eu.id ? `${p.name} (eu)` : p.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="campo-texto">
                <Avatar id={t.assignee_id} nome={nomeDe(t.assignee_id, pessoas)} />
                {nomeDe(t.assignee_id, pessoas)}
              </span>
            )}
          </dd>

          <dt>
            <Store size={14} /> Cliente
          </dt>
          <dd>
            <CampoCliente valor={t.client_id} aoEscolher={(id) => void atualizarTarefa(t.id, { client_id: id })} />
          </dd>

          <dt>
            <Flame size={14} /> Prioridade
          </dt>
          <dd>
            <PopoverPrioridade valor={t.priority} aoEscolher={(p) => void atualizarTarefa(t.id, { priority: p })} />
          </dd>

          <dt>
            <Clock size={14} /> Prazo
          </dt>
          <dd className="campos-linha">
            <PopoverData valor={t.due_date} aoEscolher={(d) => void atualizarTarefa(t.id, { due_date: d })} />
            <span className="campo-dica">início</span>
            <PopoverData valor={t.start_date} rotuloVazio="—" aoEscolher={(d) => void atualizarTarefa(t.id, { start_date: d })} />
          </dd>

          <dt>
            <Sun size={14} /> Hoje
          </dt>
          <dd>
            <button
              type="button"
              className={`alternador ${t.is_focus_today ? 'on' : ''}`}
              aria-pressed={t.is_focus_today}
              onClick={() => void atualizarTarefa(t.id, { is_focus_today: !t.is_focus_today })}
              title="Aparece em Hoje mesmo sem prazo para hoje"
            >
              Foco de hoje
            </button>
          </dd>
        </dl>

        <section className="drawer-secao">
          <h3>Notas</h3>
          <textarea
            className="textarea"
            rows={3}
            placeholder="Detalhes, contatos, combinados…"
            value={notas}
            maxLength={10000}
            onFocus={() => (editandoNotas.current = true)}
            onChange={(e) => setNotas(e.target.value)}
            onBlur={salvarNotas}
          />
        </section>

        <Checklist t={t} itens={detalhes?.checklist ?? null} aoMudar={(checklist) => setDetalhes((d) => (d ? { ...d, checklist } : d))} />

        <AndamentoSecao t={t} itens={detalhes?.andamento ?? null} pessoas={pessoas} aoMudar={carregar} />
      </div>

      <footer className="drawer-rodape">
        <span>
          Criada por {nomeDe(t.created_by, pessoas)} · {quandoFoi(t.created_at)}
        </span>
        {podeExcluir(t, eu) &&
          (confirmarExclusao ? (
            <span className="confirmar">
              <button type="button" className="btn btn-quieto btn-p" onClick={() => setConfirmarExclusao(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-perigo btn-p"
                onClick={() => {
                  fecharTarefa();
                  void excluirTarefa(t.id);
                }}
              >
                <Trash2 size={14} /> Excluir de vez
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-quieto btn-p texto-perigo" onClick={() => setConfirmarExclusao(true)}>
              <Trash2 size={14} /> Excluir
            </button>
          ))}
      </footer>
    </>
  );
}

// ─── Passos (checklist) ─────────────────────────────────────────────────────
function Checklist({ t, itens, aoMudar }: { t: Tarefa; itens: ItemChecklist[] | null; aoMudar: (l: ItemChecklist[]) => void }) {
  const [novo, setNovo] = useState('');

  const aplicar = (lista: ItemChecklist[]) => {
    aoMudar(lista);
    aplicarTarefaDoServidor({ ...t, checklist_total: lista.length, checklist_done: lista.filter((i) => i.is_done).length });
  };
  const chamar = async (p: Promise<{ checklist: ItemChecklist[] }>) => {
    try {
      aplicar((await p).checklist);
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    }
  };
  const adicionar = () => {
    const titulo = novo.trim();
    if (!titulo) return;
    setNovo('');
    void chamar(api.post(`/api/tarefas/${t.id}/checklist`, { title: titulo }));
  };
  const marcar = (i: ItemChecklist) => {
    if (itens) aoMudar(itens.map((x) => (x.id === i.id ? { ...x, is_done: !x.is_done } : x)));
    void chamar(api.patch(`/api/checklist/${i.id}`, { is_done: !i.is_done }));
  };

  const feitos = itens?.filter((i) => i.is_done).length ?? t.checklist_done;
  const total = itens?.length ?? t.checklist_total;
  return (
    <section className="drawer-secao">
      <h3>
        Passos {total > 0 && <span className="contador">{feitos}/{total}</span>}
      </h3>
      {total === 0 && <p className="campo-ajuda">Se a tarefa tem várias partes, liste aqui e vá marcando.</p>}
      {itens === null ? (
        <div className="esqueleto" />
      ) : (
        itens.length > 0 && (
          <ul className="checklist">
            {itens.map((i) => (
              <li key={i.id} className={i.is_done ? 'feito' : ''}>
                <button type="button" className={`check-quadrado ${i.is_done ? 'on' : ''}`} onClick={() => marcar(i)} aria-label={i.is_done ? 'Desmarcar' : 'Marcar como feito'}>
                  {i.is_done && <Check size={12} strokeWidth={3} />}
                </button>
                <span className="checklist-texto">{i.title}</span>
                <span className="checklist-acoes">
                  <button type="button" className="icone-btn icone-btn-p" onClick={() => void chamar(api.delete(`/api/checklist/${i.id}`))} aria-label={`Excluir o passo ${i.title}`}>
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )
      )}
      <form
        className="checklist-novo"
        onSubmit={(e) => {
          e.preventDefault();
          adicionar();
        }}
      >
        <input className="input" placeholder="Novo passo" value={novo} maxLength={300} onChange={(e) => setNovo(e.target.value)} aria-label="Novo passo" />
        <button type="submit" className="btn btn-quieto" disabled={!novo.trim()}>
          <Plus size={15} aria-hidden="true" /> Adicionar
        </button>
      </form>
    </section>
  );
}

// ─── Andamento: resolveu ou não, e como foi ─────────────────────────────────
function AndamentoSecao({
  t,
  itens,
  pessoas,
  aoMudar,
}: {
  t: Tarefa;
  itens: Andamento[] | null;
  pessoas: Pessoa[];
  aoMudar: () => void;
}) {
  const [escolha, setEscolha] = useState<'ok' | 'fail' | null>(null);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const resolveu = escolha === 'ok';

  const escolher = (e: 'ok' | 'fail') => setEscolha((atual) => (atual === e ? null : e));
  const cancelar = () => {
    setEscolha(null);
    setTexto('');
  };
  const salvar = async () => {
    const body = texto.trim();
    if (!escolha || !body) return;
    setEnviando(true);
    try {
      // "Resolveu" já conclui a tarefa
      const r = await api.post<{ tarefa: Tarefa }>(`/api/tarefas/${t.id}/andamento`, { kind: 'attempt', outcome: escolha, body, concluir: escolha === 'ok' });
      aplicarTarefaDoServidor(r.tarefa);
      toast.ok(escolha === 'ok' ? 'Resolvida e concluída' : 'Registrado: não resolveu');
      cancelar();
      aoMudar();
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="drawer-secao">
      <h3>Andamento</h3>
      <div className="andamento-form">
        <div className="andamento-botoes">
          <button type="button" className={`btn btn-p btn-ok ${resolveu ? 'on' : ''}`} aria-pressed={resolveu} onClick={() => escolher('ok')}>
            <CheckCircle2 size={15} aria-hidden="true" /> Resolveu
          </button>
          <button type="button" className={`btn btn-p btn-falha ${escolha === 'fail' ? 'on' : ''}`} aria-pressed={escolha === 'fail'} onClick={() => escolher('fail')}>
            <XCircle size={15} aria-hidden="true" /> Não resolveu
          </button>
        </div>
        {escolha && (
          <form
            className="andamento-relato"
            onSubmit={(e) => {
              e.preventDefault();
              void salvar();
            }}
          >
            <label className="campo">
              <span className="rotulo">{resolveu ? 'Como resolveu?' : 'Por que não resolveu?'}</span>
              <textarea
                className="textarea"
                rows={3}
                autoFocus
                placeholder={resolveu ? 'Ex.: levei a sugestão nas três lojas e os gerentes aprovaram.' : 'Ex.: o gerente não estava; volto amanhã às 10h.'}
                value={texto}
                maxLength={4000}
                onChange={(e) => setTexto(e.target.value)}
              />
            </label>
            <div className="andamento-botoes">
              <button type="submit" className="btn btn-p btn-acao" disabled={enviando || !texto.trim()}>
                {enviando ? 'Salvando…' : resolveu ? 'Salvar e concluir' : 'Salvar'}
              </button>
              <button type="button" className="btn btn-p btn-quieto" onClick={cancelar}>
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>

      {itens === null ? (
        <div className="esqueleto" />
      ) : (
        <ol className="linha-tempo">
          {itens.map((e) => (
            <li key={e.id} className={`evento evento-${e.kind} ${e.outcome ? `evento-${e.outcome}` : ''}`}>
              <span className="evento-ponto" aria-hidden="true" />
              <div className="evento-corpo">
                <p>{descreverEvento(e, pessoas)}</p>
                {e.body && <blockquote>{e.body}</blockquote>}
                <small>
                  {quandoFoi(e.created_at)}
                  {e.source === 'whatsapp' && ' · via WhatsApp'}
                </small>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function descreverEvento(e: Andamento, pessoas: Pessoa[]): string {
  const quem = e.author_name ? primeiroNome(e.author_name) : 'Alguém';
  const m = e.meta || {};
  switch (e.kind) {
    case 'created':
      return m.assignee_id && m.assignee_id !== e.author_id ? `${quem} criou e passou para ${nomeDe(m.assignee_id, pessoas)}` : `${quem} criou a tarefa`;
    case 'comment':
      return `${quem} comentou`;
    case 'attempt':
      return e.outcome === 'ok' ? `${quem}: resolveu` : `${quem}: não resolveu`;
    case 'status':
      return `${quem} mudou de ${STATUS_LABELS[m.from as Status] ?? m.from} para ${STATUS_LABELS[m.to as Status] ?? m.to}`;
    case 'assigned':
      return `${quem} passou para ${nomeDe(m.to, pessoas)}`;
    case 'due_changed':
      return `${quem} mudou o prazo: ${m.from ? dataCurta(m.from) : 'sem prazo'} → ${m.to ? dataCurta(m.to) : 'sem prazo'}`;
    default:
      return quem;
  }
}
