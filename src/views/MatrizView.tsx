import { useMemo, useState, type DragEvent } from 'react';
import { CalendarClock, Flame, Forward, Trash } from 'lucide-react';
import type { Tarefa } from '../types';
import { atualizarTarefa, useEstado } from '../lib/store';
import { useUi } from '../lib/ui';
import { daBusca, daPessoa } from '../lib/filtros';
import { CartaoTarefa, idArrastado } from '../components/CartaoTarefa';
import { Carregando } from '../components/Kit';

type Quadrante = 'faca' | 'agende' | 'delegue' | 'elimine';

const QUADRANTES: { id: Quadrante; titulo: string; dica: string; importante: boolean; urgente: boolean; icone: typeof Flame }[] = [
  { id: 'faca', titulo: 'Faça agora', dica: 'Importante e urgente', importante: true, urgente: true, icone: Flame },
  { id: 'agende', titulo: 'Agende', dica: 'Importante, sem pressa', importante: true, urgente: false, icone: CalendarClock },
  { id: 'delegue', titulo: 'Delegue', dica: 'Urgente, pouco importante', importante: false, urgente: true, icone: Forward },
  { id: 'elimine', titulo: 'Elimine ou classifique', dica: 'Nem importante, nem urgente (tarefas novas começam aqui)', importante: false, urgente: false, icone: Trash },
];

const quadranteDe = (t: Tarefa): Quadrante =>
  t.is_important ? (t.is_urgent ? 'faca' : 'agende') : t.is_urgent ? 'delegue' : 'elimine';

/** Produtividade: Matriz de Eisenhower (importante × urgente). */
export function MatrizView() {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { filtroPessoa, filtroCliente, busca } = useUi();
  const [sobre, setSobre] = useState<Quadrante | null>(null);

  const grupos = useMemo(() => {
    const g: Record<Quadrante, Tarefa[]> = { faca: [], agende: [], delegue: [], elimine: [] };
    for (const t of daBusca(daPessoa(tarefas, filtroPessoa, eu, filtroCliente), busca)) if (t.status !== 'done') g[quadranteDe(t)].push(t);
    return g;
  }, [tarefas, filtroPessoa, filtroCliente, eu, busca]);

  if (!eu) return null;
  if (!carregado) return <Carregando />;

  const soltar = (e: DragEvent, q: (typeof QUADRANTES)[number]) => {
    e.preventDefault();
    setSobre(null);
    const id = idArrastado(e);
    const t = id ? tarefas.find((x) => x.id === id) : null;
    if (!t || quadranteDe(t) === q.id) return;
    void atualizarTarefa(t.id, { is_important: q.importante, is_urgent: q.urgente }, { aviso: `Movida para “${q.titulo}”` });
  };

  return (
    <div className="matriz-view">
      <div className="matriz-eixos" aria-hidden="true">
        <span>Urgente</span>
        <span>Não urgente</span>
      </div>
      <div className="matriz">
        {QUADRANTES.map((q) => {
          const Icone = q.icone;
          return (
            <section
              key={q.id}
              className={`quadrante quadrante-${q.id} ${sobre === q.id ? 'sobre' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (sobre !== q.id) setSobre(q.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(null);
              }}
              onDrop={(e) => soltar(e, q)}
            >
              <header>
                <span className="quadrante-icone">
                  <Icone size={16} />
                </span>
                <div>
                  <h2>{q.titulo}</h2>
                  <p>{q.dica}</p>
                </div>
                <span className="secao-num">{grupos[q.id].length}</span>
              </header>
              <div className="kanban-cartoes">
                {grupos[q.id].map((t) => (
                  <CartaoTarefa key={t.id} t={t} pessoas={pessoas} mostrarDono={eu.role === 'ceo'} />
                ))}
                {!grupos[q.id].length && <p className="kanban-vazio">Arraste uma tarefa para cá</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
