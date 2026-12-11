import { useMemo } from 'react';
import { CalendarCheck, Inbox, PartyPopper, Search, Sun } from 'lucide-react';
import type { Tarefa } from '../types';
import { useEstado } from '../lib/store';
import { definirUi, useUi } from '../lib/ui';
import { atrasadas, daBusca, daCaixa, daPessoa, deHoje, proximosDias, type ModoLista } from '../lib/filtros';
import { dataLonga, diaDe, hoje, rotuloData, somarDias } from '../lib/datas';
import { PESO_PRIORIDADE } from '../lib/rotulos';
import { TaskRow } from '../components/TaskRow';
import { AddTaskInline } from '../components/AddTaskInline';
import { Carregando, Interruptor, Vazio } from '../components/Kit';

export type { ModoLista };

interface Secao {
  chave: string;
  titulo?: string;
  dica?: string;
  tom?: 'alerta';
  tarefas: Tarefa[];
}

const porPrioridade = (a: Tarefa, b: Tarefa) =>
  PESO_PRIORIDADE[b.priority] - PESO_PRIORIDADE[a.priority] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.position - b.position;

export function ListaView({ modo }: { modo: ModoLista }) {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { filtroPessoa, filtroCliente, busca, mostrarConcluidas } = useUi();
  const base = hoje();

  const visiveis = useMemo(() => daBusca(daPessoa(tarefas, filtroPessoa, eu, filtroCliente), busca), [tarefas, filtroPessoa, filtroCliente, eu, busca]);

  const secoes = useMemo<Secao[]>(() => {
    const concluidasHoje = visiveis.filter((t) => t.status === 'done' && t.completed_at && diaDe(t.completed_at) === base);
    switch (modo) {
      case 'hoje': {
        const lista: Secao[] = [
          { chave: 'atrasadas', titulo: 'Atrasadas', tom: 'alerta', tarefas: atrasadas(visiveis, base).sort(porPrioridade) },
          { chave: 'hoje', titulo: 'Para hoje', tarefas: deHoje(visiveis, base).sort(porPrioridade) },
        ];
        if (mostrarConcluidas) lista.push({ chave: 'feitas', titulo: 'Concluídas hoje', tarefas: concluidasHoje });
        return lista;
      }
      case 'inbox':
        return [{ chave: 'inbox', tarefas: daCaixa(visiveis) }];
      case 'proximos': {
        const janela = proximosDias(visiveis, base, 7).filter((t) => mostrarConcluidas || t.status !== 'done');
        const dias: Secao[] = [];
        for (let i = 0; i <= 7; i++) {
          const dia = somarDias(base, i);
          const doDia = janela.filter((t) => t.due_date === dia).sort(porPrioridade);
          if (doDia.length) dias.push({ chave: dia, titulo: rotuloData(dia), dica: dataLonga(dia), tarefas: doDia });
        }
        return dias;
      }
      case 'todas':
      default: {
        const abertas = visiveis.filter((t) => t.status !== 'done');
        const lista: Secao[] = [{ chave: 'abertas', tarefas: abertas }];
        if (mostrarConcluidas) {
          const feitas = visiveis
            .filter((t) => t.status === 'done')
            .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));
          lista.push({ chave: 'feitas', titulo: 'Concluídas (últimos 60 dias)', tarefas: feitas });
        }
        return lista;
      }
    }
  }, [modo, visiveis, base, mostrarConcluidas]);

  if (!eu) return null;
  const total = secoes.reduce((n, s) => n + s.tarefas.length, 0);
  const defaultsAdd = modo === 'hoje' || modo === 'proximos' ? { dueDate: base } : modo === 'inbox' ? { status: 'inbox' as const } : {};

  return (
    <div className="lista-view">
      <AddTaskInline {...defaultsAdd} />

      <div className="barra-ferramentas">
        <span className="contagem">
          {total} {total === 1 ? 'tarefa' : 'tarefas'}
          {busca && <> para “{busca}”</>}
        </span>
        {modo !== 'inbox' && (
          <Interruptor
            ligado={mostrarConcluidas}
            aoMudar={(v) => definirUi({ mostrarConcluidas: v })}
            rotulo="Mostrar concluídas"
          />
        )}
      </div>

      {!carregado ? (
        <Carregando />
      ) : total === 0 ? (
        <VazioDoModo modo={modo} comBusca={Boolean(busca)} />
      ) : (
        secoes
          .filter((s) => s.tarefas.length > 0)
          .map((s) => (
            <section key={s.chave} className={`secao-lista ${s.tom === 'alerta' ? 'secao-alerta' : ''}`}>
              {s.titulo && (
                <header className="secao-cabeca">
                  <h2>{s.titulo}</h2>
                  {s.dica && <span>{s.dica}</span>}
                  <span className="secao-num">{s.tarefas.length}</span>
                </header>
              )}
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

function VazioDoModo({ modo, comBusca }: { modo: ModoLista; comBusca: boolean }) {
  if (comBusca) return <Vazio icone={<Search size={22} />} titulo="Nada encontrado" texto="Tente outra palavra, ou o código da tarefa (#12)." />;
  if (modo === 'hoje') return <Vazio icone={<Sun size={22} />} titulo="Dia livre por aqui" texto="Nada vence hoje e nada está atrasado. Marque “Foco de hoje” numa tarefa para ela aparecer aqui." />;
  if (modo === 'inbox') return <Vazio icone={<Inbox size={22} />} titulo="Caixa de entrada zerada" texto="Tarefas novas que chegam para você aparecem aqui até você organizar." />;
  if (modo === 'proximos') return <Vazio icone={<CalendarCheck size={22} />} titulo="Semana tranquila" texto="Nenhuma tarefa com prazo nos próximos 7 dias." />;
  return <Vazio icone={<PartyPopper size={22} />} titulo="Tudo em dia" texto="Nenhuma tarefa em aberto. Crie uma no campo acima (atalho N)." />;
}
