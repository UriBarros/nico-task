import { useMemo, useState, type DragEvent } from 'react';
import { Plus } from 'lucide-react';
import type { Status, Tarefa } from '../types';
import { atualizarTarefa, useEstado } from '../lib/store';
import { abrirNovaTarefa, useUi } from '../lib/ui';
import { daBusca, daPessoa, doModo, type ModoLista } from '../lib/filtros';
import { STATUS_LABELS, STATUS_ORDEM } from '../lib/rotulos';
import { CartaoTarefa, idArrastado } from '../components/CartaoTarefa';
import { Carregando } from '../components/Kit';

const QUATORZE_DIAS = 14 * 86400000;

export function KanbanView({ modo = 'todas' }: { modo?: ModoLista }) {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { filtroPessoa, filtroCliente, busca } = useUi();
  const [sobreColuna, setSobreColuna] = useState<Status | null>(null);
  const [sobreCartao, setSobreCartao] = useState<string | null>(null);

  const colunas = useMemo(() => {
    const visiveis = doModo(daBusca(daPessoa(tarefas, filtroPessoa, eu, filtroCliente), busca), modo);
    const agora = Date.now();
    const mapa = Object.fromEntries(STATUS_ORDEM.map((s) => [s, [] as Tarefa[]])) as Record<Status, Tarefa[]>;
    for (const t of visiveis) {
      if (t.status === 'done' && (!t.completed_at || agora - Date.parse(t.completed_at) > QUATORZE_DIAS)) continue;
      mapa[t.status].push(t);
    }
    for (const s of STATUS_ORDEM) {
      mapa[s].sort((a, b) =>
        s === 'done' ? (b.completed_at ?? '').localeCompare(a.completed_at ?? '') : a.position - b.position || a.created_at.localeCompare(b.created_at),
      );
    }
    return mapa;
  }, [tarefas, filtroPessoa, filtroCliente, eu, busca, modo]);

  if (!eu) return null;
  if (!carregado) return <Carregando />;

  const soltar = (e: DragEvent, status: Status) => {
    e.preventDefault();
    const id = idArrastado(e);
    setSobreColuna(null);
    const alvo = sobreCartao;
    setSobreCartao(null);
    if (!id) return;
    const t = tarefas.find((x) => x.id === id);
    if (!t) return;
    const lista = colunas[status].filter((x) => x.id !== id);
    let posicao: number;
    const idx = alvo ? lista.findIndex((x) => x.id === alvo) : -1;
    if (idx >= 0) {
      const anterior = lista[idx - 1];
      posicao = anterior ? (anterior.position + lista[idx].position) / 2 : lista[idx].position - 1;
    } else {
      posicao = lista.length ? lista[lista.length - 1].position + 1 : t.position;
    }
    if (t.status === status && t.position === posicao) return;
    void atualizarTarefa(id, { status, position: posicao }, t.status !== status ? { aviso: `Movida para ${STATUS_LABELS[status]}` } : {});
  };

  return (
    <div className="kanban">
      {STATUS_ORDEM.map((s) => (
        <section
          key={s}
          className={`kanban-coluna coluna-${s} ${sobreColuna === s ? 'sobre' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (sobreColuna !== s) setSobreColuna(s);
            // Fora de um cartão (espaço vazio da coluna): solta no fim
            const alvo = e.target as HTMLElement;
            if (sobreCartao && !alvo.closest('.cartao-tarefa')) setSobreCartao(null);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setSobreColuna(null);
              setSobreCartao(null);
            }
          }}
          onDrop={(e) => soltar(e, s)}
          aria-label={STATUS_LABELS[s]}
        >
          <header className="kanban-cabeca">
            <span className={`kanban-ponto ponto-${s}`} />
            <h2>{STATUS_LABELS[s]}</h2>
            <span className="secao-num">{colunas[s].length}</span>
            {s !== 'done' && (
              <button type="button" className="icone-btn icone-btn-p" onClick={() => abrirNovaTarefa({ status: s })} aria-label={`Nova tarefa em ${STATUS_LABELS[s]}`}>
                <Plus size={16} />
              </button>
            )}
          </header>
          <div className="kanban-cartoes">
            {colunas[s].map((t) => (
              <div key={t.id} className={sobreCartao === t.id ? 'alvo-antes' : ''}>
                <CartaoTarefa
                  t={t}
                  pessoas={pessoas}
                  mostrarDono={eu.role === 'ceo'}
                  aoArrastarSobre={() => sobreCartao !== t.id && setSobreCartao(t.id)}
                />
              </div>
            ))}
            {colunas[s].length === 0 && <p className="kanban-vazio">Arraste uma tarefa para cá</p>}
            {s === 'done' && colunas[s].length > 0 && <p className="kanban-nota">Concluídas nos últimos 14 dias</p>}
          </div>
        </section>
      ))}
    </div>
  );
}
