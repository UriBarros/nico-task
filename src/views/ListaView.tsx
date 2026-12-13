import { useMemo } from 'react';
import { PartyPopper, Search } from 'lucide-react';
import type { Tarefa } from '../types';
import { useEstado } from '../lib/store';
import { definirUi, useUi } from '../lib/ui';
import { daBusca, daPessoa, estaAtrasada } from '../lib/filtros';
import { dataLonga, hoje, somarDias } from '../lib/datas';
import { PESO_PRIORIDADE } from '../lib/rotulos';
import { TaskRow } from '../components/TaskRow';
import { AddTaskInline } from '../components/AddTaskInline';
import { Carregando, Interruptor, Vazio } from '../components/Kit';

interface Secao {
  chave: string;
  titulo: string;
  dica?: string;
  tom?: 'alerta';
  tarefas: Tarefa[];
}

const porPrioridade = (a: Tarefa, b: Tarefa) =>
  PESO_PRIORIDADE[b.priority] - PESO_PRIORIDADE[a.priority] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.position - b.position;
const porPrazo = (a: Tarefa, b: Tarefa) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || porPrioridade(a, b);

/**
 * Uma lista só, separada por prazo. Cada tarefa aberta cai em UMA seção:
 * aguardando cliente (bola com o cliente, não é cobrada) > atrasada > hoje (vence hoje ou foco de hoje)
 * > próximos 7 dias > depois > sem prazo.
 */
export function ListaView() {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { filtroPessoa, filtroCliente, busca, mostrarConcluidas } = useUi();
  const base = hoje();

  const visiveis = useMemo(() => daBusca(daPessoa(tarefas, filtroPessoa, eu, filtroCliente), busca), [tarefas, filtroPessoa, filtroCliente, eu, busca]);

  const { secoes, abertas } = useMemo(() => {
    const fimDaSemana = somarDias(base, 7);
    const g = { atrasadas: [] as Tarefa[], hoje: [] as Tarefa[], semana: [] as Tarefa[], depois: [] as Tarefa[], semPrazo: [] as Tarefa[], aguardando: [] as Tarefa[] };
    let abertas = 0;
    for (const t of visiveis) {
      if (t.status === 'done') continue;
      abertas++;
      if (t.status === 'waiting') g.aguardando.push(t);
      else if (estaAtrasada(t, base)) g.atrasadas.push(t);
      else if (t.due_date === base || t.is_focus_today) g.hoje.push(t);
      else if (!t.due_date) g.semPrazo.push(t);
      else if (t.due_date <= fimDaSemana) g.semana.push(t);
      else g.depois.push(t);
    }
    const lista: Secao[] = [
      { chave: 'atrasadas', titulo: 'Atrasadas', tom: 'alerta', tarefas: g.atrasadas.sort(porPrazo) },
      { chave: 'hoje', titulo: 'Hoje', dica: dataLonga(base), tarefas: g.hoje.sort(porPrioridade) },
      { chave: 'semana', titulo: 'Próximos 7 dias', tarefas: g.semana.sort(porPrazo) },
      { chave: 'depois', titulo: 'Depois', tarefas: g.depois.sort(porPrazo) },
      { chave: 'sem-prazo', titulo: 'Sem prazo', tarefas: g.semPrazo.sort(porPrioridade) },
      { chave: 'aguardando', titulo: 'Aguardando cliente', dica: 'não conta como atraso', tarefas: g.aguardando.sort(porPrazo) },
    ];
    if (mostrarConcluidas) {
      const feitas = visiveis
        .filter((t) => t.status === 'done')
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));
      lista.push({ chave: 'feitas', titulo: 'Concluídas (últimos 60 dias)', tarefas: feitas });
    }
    return { secoes: lista, abertas };
  }, [visiveis, base, mostrarConcluidas]);

  if (!eu) return null;
  const total = secoes.reduce((n, s) => n + s.tarefas.length, 0);

  return (
    <div className="lista-view">
      <AddTaskInline />

      <div className="barra-ferramentas">
        <span className="contagem">
          {abertas} {abertas === 1 ? 'tarefa em aberto' : 'tarefas em aberto'}
          {busca && <> para “{busca}”</>}
        </span>
        <Interruptor ligado={mostrarConcluidas} aoMudar={(v) => definirUi({ mostrarConcluidas: v })} rotulo="Mostrar concluídas" />
      </div>

      {!carregado ? (
        <Carregando />
      ) : total === 0 ? (
        <VazioDaLista comBusca={Boolean(busca)} />
      ) : (
        secoes
          .filter((s) => s.tarefas.length > 0)
          .map((s) => (
            <section key={s.chave} className={`secao-lista ${s.tom === 'alerta' ? 'secao-alerta' : ''}`}>
              <header className="secao-cabeca">
                <h2>{s.titulo}</h2>
                {s.dica && <span>{s.dica}</span>}
                <span className="secao-num">{s.tarefas.length}</span>
              </header>
              <div className="cartao-lista">
                {s.tarefas.map((t) => (
                  <TaskRow key={t.id} t={t} eu={eu} pessoas={pessoas} />
                ))}
              </div>
            </section>
          ))
      )}
    </div>
  );
}

function VazioDaLista({ comBusca }: { comBusca: boolean }) {
  if (comBusca) return <Vazio icone={<Search size={22} />} titulo="Nada encontrado" texto="Tente outra palavra, ou o código da tarefa (#12)." />;
  return <Vazio icone={<PartyPopper size={22} />} titulo="Tudo em dia" texto="Nenhuma tarefa em aberto. Crie uma no campo acima (atalho N)." />;
}
