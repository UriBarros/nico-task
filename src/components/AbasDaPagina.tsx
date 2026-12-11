// Páginas com abas: o que antes era um item por tela na barra lateral agora é uma aba aqui.
import { useMemo } from 'react';
import { ICONES_VISAO } from '../lib/rotas';
import { aoClicarLink, useCaminho } from '../lib/router';
import { useEstado } from '../lib/store';
import { definirUi, useUi, type VisaoTarefas } from '../lib/ui';
import { atrasadas, daCaixa, daPessoa, deHoje, proximosDias, type ModoLista } from '../lib/filtros';
import { hoje } from '../lib/datas';
import { ListaView } from '../views/ListaView';
import { KanbanView } from '../views/KanbanView';
import { CalendarioView } from '../views/CalendarioView';
import { MatrizView } from '../views/MatrizView';
import { TriadeView } from '../views/TriadeView';

interface Aba {
  caminho: string;
  titulo: string;
  n?: number;
  alerta?: boolean;
}

function Abas({ abas, rotulo }: { abas: Aba[]; rotulo: string }) {
  const caminho = useCaminho();
  return (
    <nav className="abas" aria-label={rotulo}>
      {abas.map((a) => {
        const ativa = a.caminho === caminho;
        return (
          <a
            key={a.caminho}
            href={a.caminho}
            className={`aba ${ativa ? 'on' : ''}`}
            aria-current={ativa ? 'page' : undefined}
            onClick={(e) => aoClicarLink(e, a.caminho)}
          >
            {a.titulo}
            {a.n !== undefined && a.n > 0 && <span className={`aba-num ${a.alerta ? 'alerta' : ''}`}>{a.n}</span>}
          </a>
        );
      })}
    </nav>
  );
}

const VISOES: { id: VisaoTarefas; titulo: string }[] = [
  { id: 'lista', titulo: 'Lista' },
  { id: 'kanban', titulo: 'Kanban' },
  { id: 'calendario', titulo: 'Calendário' },
];

/** Tarefas: abas (Hoje, Caixa, Próximos, Todas) × visão (Lista, Kanban, Calendário). */
export function PaginaTarefas({ modo }: { modo: ModoLista }) {
  const { tarefas, eu } = useEstado();
  const { filtroPessoa, filtroCliente, visaoTarefas } = useUi();

  const abas = useMemo<Aba[]>(() => {
    const minhas = daPessoa(tarefas, filtroPessoa, eu, filtroCliente);
    const base = hoje();
    const nAtrasadas = atrasadas(minhas, base).length;
    const nCaixa = daCaixa(minhas).length;
    return [
      { caminho: '/hoje', titulo: 'Hoje', n: deHoje(minhas, base).length + nAtrasadas, alerta: nAtrasadas > 0 },
      { caminho: '/inbox', titulo: 'Caixa de entrada', n: nCaixa, alerta: nCaixa > 0 },
      { caminho: '/proximos', titulo: 'Próximos 7 dias', n: proximosDias(minhas, base, 7).filter((t) => t.status !== 'done').length },
      { caminho: '/todas', titulo: 'Todas', n: minhas.filter((t) => t.status !== 'done').length },
    ];
  }, [tarefas, filtroPessoa, filtroCliente, eu]);

  return (
    <div className="pagina-abas">
      <div className="abas-barra">
        <Abas abas={abas} rotulo="Recorte das tarefas" />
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
      {visaoTarefas === 'kanban' ? (
        <KanbanView modo={modo} />
      ) : visaoTarefas === 'calendario' ? (
        <CalendarioView modo={modo} />
      ) : (
        <ListaView modo={modo} />
      )}
    </div>
  );
}

/** Prioridades: Matriz de Eisenhower e Tríade do Tempo. */
export function PaginaPrioridades() {
  const caminho = useCaminho();
  return (
    <div className="pagina-abas">
      <div className="abas-barra">
        <Abas
          rotulo="Método de priorização"
          abas={[
            { caminho: '/produtividade', titulo: 'Matriz de Eisenhower' },
            { caminho: '/triade', titulo: 'Tríade do Tempo' },
          ]}
        />
      </div>
      {caminho === '/triade' ? <TriadeView /> : <MatrizView />}
    </div>
  );
}
