import { useMemo, useState, type DragEvent } from 'react';
import { CircleDashed } from 'lucide-react';
import type { Esfera, Tarefa } from '../types';
import { atualizarTarefa, useEstado } from '../lib/store';
import { useUi } from '../lib/ui';
import { daBusca, daPessoa } from '../lib/filtros';
import { ESFERAS, SPHERE_DESCRICOES, SPHERE_LABELS } from '../lib/rotulos';
import { CartaoTarefa, idArrastado } from '../components/CartaoTarefa';
import { Carregando } from '../components/Kit';

const IDEAL: Record<Esfera, number> = { importante: 70, urgente: 20, circunstancial: 10 };

export function TriadeView() {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { filtroPessoa, filtroCliente, busca } = useUi();
  const [sobre, setSobre] = useState<Esfera | 'nenhuma' | null>(null);

  const grupos = useMemo(() => {
    const abertas = daBusca(daPessoa(tarefas, filtroPessoa, eu, filtroCliente), busca).filter((t) => t.status !== 'done');
    const g: Record<Esfera | 'nenhuma', Tarefa[]> = { importante: [], urgente: [], circunstancial: [], nenhuma: [] };
    for (const t of abertas) g[t.time_sphere ?? 'nenhuma'].push(t);
    return g;
  }, [tarefas, filtroPessoa, filtroCliente, eu, busca]);

  if (!eu) return null;
  if (!carregado) return <Carregando />;

  const classificadas = ESFERAS.reduce((n, s) => n + grupos[s].length, 0);
  const soltar = (e: DragEvent, alvo: Esfera | null) => {
    e.preventDefault();
    setSobre(null);
    const id = idArrastado(e);
    const t = id ? tarefas.find((x) => x.id === id) : null;
    if (t && t.time_sphere !== alvo) void atualizarTarefa(t.id, { time_sphere: alvo }, { aviso: alvo ? `Marcada como ${SPHERE_LABELS[alvo]}` : 'Sem esfera' });
  };
  const alvoDeArraste = (chave: Esfera | 'nenhuma') => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      if (sobre !== chave) setSobre(chave);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(null);
    },
    onDrop: (e: DragEvent) => soltar(e, chave === 'nenhuma' ? null : chave),
  });

  return (
    <div className="triade-view">
      <div className="triade-placar">
        <div className="triade-barra" aria-label="Distribuição atual">
          {ESFERAS.map((s) => {
            const pct = classificadas ? Math.round((grupos[s].length / classificadas) * 100) : 0;
            return pct > 0 ? (
              <span key={s} className={`esfera-fundo-${s}`} style={{ width: `${pct}%` }} title={`${SPHERE_LABELS[s]}: ${pct}%`} />
            ) : null;
          })}
        </div>
        <ul className="triade-legenda">
          {ESFERAS.map((s) => {
            const pct = classificadas ? Math.round((grupos[s].length / classificadas) * 100) : 0;
            return (
              <li key={s}>
                <span className={`bolinha esfera-fundo-${s}`} />
                {SPHERE_LABELS[s]} <strong>{pct}%</strong> <small>ideal {IDEAL[s]}%</small>
              </li>
            );
          })}
        </ul>
      </div>

      <section className={`bandeja ${sobre === 'nenhuma' ? 'sobre' : ''}`} {...alvoDeArraste('nenhuma')}>
        <header className="secao-cabeca">
          <CircleDashed size={16} />
          <h2>Sem esfera</h2>
          <span className="secao-num">{grupos.nenhuma.length}</span>
          <span>Arraste cada tarefa para a coluna certa.</span>
        </header>
        <div className="bandeja-cartoes">
          {grupos.nenhuma.map((t) => (
            <CartaoTarefa key={t.id} t={t} pessoas={pessoas} mostrarDono={eu.role === 'ceo'} />
          ))}
          {!grupos.nenhuma.length && <p className="kanban-vazio">Todas as tarefas abertas já têm esfera.</p>}
        </div>
      </section>

      <div className="triade-colunas">
        {ESFERAS.map((s) => (
          <section key={s} className={`triade-coluna esfera-borda-${s} ${sobre === s ? 'sobre' : ''}`} {...alvoDeArraste(s)}>
            <header>
              <h2>
                <span className={`bolinha esfera-fundo-${s}`} />
                {SPHERE_LABELS[s]}
                <span className="secao-num">{grupos[s].length}</span>
              </h2>
              <p>{SPHERE_DESCRICOES[s]}</p>
            </header>
            <div className="kanban-cartoes">
              {grupos[s].map((t) => (
                <CartaoTarefa key={t.id} t={t} pessoas={pessoas} mostrarDono={eu.role === 'ceo'} />
              ))}
              {!grupos[s].length && <p className="kanban-vazio">Arraste uma tarefa para cá</p>}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
