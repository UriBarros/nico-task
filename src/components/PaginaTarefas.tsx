// Tarefas: uma lista só, separada por prazo, com três jeitos de ver (Lista, Kanban, Calendário).
import { ICONES_VISAO } from '../lib/rotas';
import { definirUi, useUi, type VisaoTarefas } from '../lib/ui';
import { ListaView } from '../views/ListaView';
import { KanbanView } from '../views/KanbanView';
import { CalendarioView } from '../views/CalendarioView';

const VISOES: { id: VisaoTarefas; titulo: string }[] = [
  { id: 'lista', titulo: 'Lista' },
  { id: 'kanban', titulo: 'Kanban' },
  { id: 'calendario', titulo: 'Calendário' },
];

export function PaginaTarefas() {
  const { visaoTarefas } = useUi();

  return (
    <div className="pagina-abas">
      <div className="abas-barra">
        <div className="segmentado" role="radiogroup" aria-label="Visualização">
          {VISOES.map((v) => {
            const Icone = ICONES_VISAO[v.id];
            const on = visaoTarefas === v.id;
            return (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`segmento segmento-icone ${on ? 'on' : ''}`}
                onClick={() => definirUi({ visaoTarefas: v.id })}
                title={v.titulo}
              >
                <Icone size={15} aria-hidden="true" />
                <span>{v.titulo}</span>
              </button>
            );
          })}
        </div>
      </div>
      {visaoTarefas === 'kanban' ? <KanbanView /> : visaoTarefas === 'calendario' ? <CalendarioView /> : <ListaView />}
    </div>
  );
}
