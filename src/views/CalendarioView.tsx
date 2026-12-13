import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Tarefa } from '../types';
import { atualizarTarefa, useEstado } from '../lib/store';
import { abrirNovaTarefa, abrirTarefa, useUi } from '../lib/ui';
import { daBusca, daPessoa, doModo, type ModoLista } from '../lib/filtros';
import { MESES_LONGOS, SEMANA_CURTA, dataLonga, diaDaSemana, hoje, somarDias } from '../lib/datas';
import { PESO_PRIORIDADE } from '../lib/rotulos';
import { iniciarArraste, idArrastado } from '../components/CartaoTarefa';
import { TaskRow } from '../components/TaskRow';
import { Carregando, Vazio } from '../components/Kit';

const MAX_POR_DIA = 3;

export function CalendarioView({ modo = 'todas' }: { modo?: ModoLista }) {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { filtroPessoa, filtroCliente, busca } = useUi();
  const base = hoje();
  const [mes, setMes] = useState(base.slice(0, 7)); // YYYY-MM
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [sobreDia, setSobreDia] = useState<string | null>(null);

  const porDia = useMemo(() => {
    const mapa = new Map<string, Tarefa[]>();
    for (const t of doModo(daBusca(daPessoa(tarefas, filtroPessoa, eu, filtroCliente), busca), modo)) {
      if (!t.due_date) continue;
      const l = mapa.get(t.due_date) ?? [];
      l.push(t);
      mapa.set(t.due_date, l);
    }
    for (const l of mapa.values()) {
      l.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || PESO_PRIORIDADE[b.priority] - PESO_PRIORIDADE[a.priority]);
    }
    return mapa;
  }, [tarefas, filtroPessoa, filtroCliente, eu, busca, modo]);

  const dias = useMemo(() => {
    const primeiro = `${mes}-01`;
    const inicio = somarDias(primeiro, -diaDaSemana(primeiro));
    const [y, m] = mes.split('-').map(Number);
    const ultimo = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const fim = somarDias(ultimo, 6 - diaDaSemana(ultimo));
    const lista: string[] = [];
    for (let d = inicio; d <= fim; d = somarDias(d, 1)) lista.push(d);
    return lista;
  }, [mes]);

  if (!eu) return null;
  if (!carregado) return <Carregando />;

  const mudarMes = (n: number) => {
    const [y, m] = mes.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMes(d.toISOString().slice(0, 7));
    setDiaSelecionado(null);
  };
  const [ano, mesNum] = mes.split('-').map(Number);
  const doDiaSelecionado = diaSelecionado ? (porDia.get(diaSelecionado) ?? []) : [];

  return (
    <div className="calendario-view">
      <div className="calendario-barra">
        <div className="calendario-nav">
          <button type="button" className="icone-btn" onClick={() => mudarMes(-1)} aria-label="Mês anterior">
            <ChevronLeft size={18} />
          </button>
          <h2>
            {MESES_LONGOS[mesNum - 1]} <span>{ano}</span>
          </h2>
          <button type="button" className="icone-btn" onClick={() => mudarMes(1)} aria-label="Próximo mês">
            <ChevronRight size={18} />
          </button>
        </div>
        <button
          type="button"
          className="btn btn-p"
          onClick={() => {
            setMes(base.slice(0, 7));
            setDiaSelecionado(base);
          }}
        >
          Hoje
        </button>
      </div>

      <div className="calendario" role="grid" aria-label={`Calendário de ${MESES_LONGOS[mesNum - 1]}`}>
        {SEMANA_CURTA.map((s) => (
          <div key={s} className="calendario-semana" role="columnheader">
            {s}
          </div>
        ))}
        {dias.map((d) => {
          const lista = porDia.get(d) ?? [];
          const foraDoMes = d.slice(0, 7) !== mes;
          const classes = [
            'calendario-dia',
            foraDoMes && 'fora',
            d === base && 'hoje',
            d === diaSelecionado && 'selecionado',
            sobreDia === d && 'sobre',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            // div e não <button>: a célula tem botões dentro (as tarefas do dia), e botão não pode
            // conter botão. Foco e Enter/Espaço vêm daqui.
            <div
              key={d}
              role="gridcell"
              className={classes}
              tabIndex={0}
              aria-label={`${dataLonga(d)}: criar tarefa neste dia`}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('.cal-tarefa, .cal-mais')) return;
                abrirNovaTarefa({ due_date: d });
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                e.preventDefault();
                abrirNovaTarefa({ due_date: d });
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (sobreDia !== d) setSobreDia(d);
              }}
              onDragLeave={() => setSobreDia((x) => (x === d ? null : x))}
              onDrop={(e) => {
                e.preventDefault();
                setSobreDia(null);
                const id = idArrastado(e);
                const t = id ? tarefas.find((x) => x.id === id) : null;
                if (t && t.due_date !== d) void atualizarTarefa(t.id, { due_date: d }, { aviso: `Prazo: ${dataLonga(d)}` });
              }}
              title="Clique para criar uma tarefa neste dia"
            >
              <span className="calendario-num">{Number(d.slice(8))}</span>
              <Plus size={14} className="calendario-mais-icone" aria-hidden="true" />
              {lista.slice(0, MAX_POR_DIA).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  draggable
                  onDragStart={(e) => iniciarArraste(e, t.id)}
                  className={`cal-tarefa prio-fundo-${t.priority} ${t.status === 'done' ? 'feita' : ''} ${t.status !== 'done' && d < base ? 'atrasada' : ''}`}
                  onClick={() => abrirTarefa(t.id)}
                  title={t.title}
                >
                  {t.title}
                </button>
              ))}
              {lista.length > MAX_POR_DIA && (
                <button type="button" className="cal-mais" onClick={() => setDiaSelecionado(d)}>
                  +{lista.length - MAX_POR_DIA} mais
                </button>
              )}
            </div>
          );
        })}
      </div>

      {diaSelecionado && (
        <section className="secao-lista">
          <header className="secao-cabeca">
            <h2>{dataLonga(diaSelecionado)}</h2>
            <span className="secao-num">{doDiaSelecionado.length}</span>
            <button type="button" className="btn btn-p" onClick={() => abrirNovaTarefa({ due_date: diaSelecionado })}>
              <Plus size={14} /> Nova tarefa neste dia
            </button>
          </header>
          {doDiaSelecionado.length ? (
            <div className="cartao-lista">
              {doDiaSelecionado.map((t) => (
                <TaskRow key={t.id} t={t} eu={eu} pessoas={pessoas} />
              ))}
            </div>
          ) : (
            <Vazio titulo="Nenhuma tarefa neste dia" />
          )}
        </section>
      )}
    </div>
  );
}
