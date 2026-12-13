import { useMemo } from 'react';
import { ArrowRight, Hourglass, PhoneOff, Store } from 'lucide-react';
import { nomeDoPapel } from '../types';
import { useEstado } from '../lib/store';
import { definirUi, useUi } from '../lib/ui';
import { navegar } from '../lib/router';
import { daPessoa, estaAtrasada } from '../lib/filtros';
import { diaDe, hoje, quandoFoi, somarDias } from '../lib/datas';
import { Avatar, Carregando, Vazio } from '../components/Kit';
import { TaskRow } from '../components/TaskRow';

export function DashboardView() {
  const { tarefas, eu, pessoas, clientes, carregado } = useEstado();
  const { filtroPessoa, filtroCliente } = useUi();
  const base = hoje();

  const dados = useMemo(() => {
    const minhas = daPessoa(tarefas, filtroPessoa, eu, filtroCliente);
    const abertas = minhas.filter((t) => t.status !== 'done');
    const todasAtencao = abertas
      .filter((t) => estaAtrasada(t, base) || t.last_attempt === 'fail')
      .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
    return { atencao: todasAtencao.slice(0, 8), totalAtencao: todasAtencao.length };
  }, [tarefas, filtroPessoa, filtroCliente, eu, base]);

  // Demandas por cliente: respeita o filtro de pessoa, mas mostra todos os clientes
  const porCliente = useMemo(() => {
    const vistas = daPessoa(tarefas, filtroPessoa, eu);
    const trintaDias = somarDias(base, -29);
    const linhas = clientes
      .filter((c) => c.active)
      .map((c) => {
        const dele = vistas.filter((t) => t.client_id === c.id);
        const abertas = dele.filter((t) => t.status !== 'done');
        return {
          c,
          abertas: abertas.length,
          atrasadas: abertas.filter((t) => estaAtrasada(t, base)).length,
          aguardando: abertas.filter((t) => t.status === 'waiting').length,
          feitas30: dele.filter((t) => t.status === 'done' && t.completed_at && diaDe(t.completed_at) >= trintaDias).length,
        };
      })
      .filter((l) => l.abertas || l.feitas30)
      .sort((a, b) => b.atrasadas - a.atrasadas || b.abertas - a.abertas || a.c.name.localeCompare(b.c.name, 'pt-BR'));
    const semCliente = vistas.filter((t) => t.status !== 'done' && !t.client_id).length;
    return { linhas, semCliente };
  }, [clientes, tarefas, filtroPessoa, eu, base]);

  const porPessoa = useMemo(() => {
    const seteDias = somarDias(base, -6);
    // Desenvolvedor tem acesso de Diretor, mas não é cobrado: fica fora do placar
    return pessoas
      .filter((p) => p.active && p.cargo !== 'desenvolvedor')
      .map((p) => {
        const dela = tarefas.filter((t) => t.assignee_id === p.id);
        const abertas = dela.filter((t) => t.status !== 'done');
        const ultima = dela.reduce<string | null>((m, t) => (t.last_event_at && (!m || t.last_event_at > m) ? t.last_event_at : m), null);
        return {
          p,
          abertas: abertas.length,
          atrasadas: abertas.filter((t) => estaAtrasada(t, base)).length,
          feitas7: dela.filter((t) => t.status === 'done' && t.completed_at && diaDe(t.completed_at) >= seteDias).length,
          semFalar: abertas.filter((t) => t.last_attempt === 'fail').length,
          ultima,
        };
      })
      .sort((a, b) => b.atrasadas - a.atrasadas || b.abertas - a.abertas);
  }, [pessoas, tarefas, base]);

  if (!eu) return null;
  if (!carregado) return <Carregando />;


  return (
    <div className="dashboard">
      <section className="painel">
        <header className="painel-cabeca">
          <h2>
            Pede atenção <span className="secao-num">{dados.totalAtencao}</span>
          </h2>
          <span>atrasadas ou sem conseguir falar</span>
        </header>
        {dados.atencao.length ? (
          <div className="cartao-lista cartao-lista-plana">
            {dados.atencao.map((t) => (
              <TaskRow key={t.id} t={t} eu={eu} pessoas={pessoas} />
            ))}
          </div>
        ) : (
          <Vazio titulo="Nada travado" texto="Quando uma tarefa atrasar ou alguém não conseguir falar com o contato, ela aparece aqui." />
        )}
        {dados.totalAtencao > dados.atencao.length && (
          <button type="button" className="painel-rodape painel-rodape-link" onClick={() => navegar('/tarefas')}>
            Ver as outras {dados.totalAtencao - dados.atencao.length} em Tarefas <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </section>

      {eu.role === 'ceo' && (
        <section className="painel">
          <header className="painel-cabeca">
            <h2>Placar da equipe</h2>
            <span>clique numa pessoa para ver as tarefas dela</span>
          </header>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th scope="col">Pessoa</th>
                  <th scope="col" className="num">Em aberto</th>
                  <th scope="col" className="num">Atrasadas</th>
                  <th scope="col" className="num">Concluídas (7 dias)</th>
                  <th scope="col" className="num">Sem conseguir falar</th>
                  <th scope="col">Último movimento</th>
                  <th scope="col"><span className="sr-only">Ação</span></th>
                </tr>
              </thead>
              <tbody>
                {porPessoa.map((l) => (
                  <tr
                    key={l.p.id}
                    className="linha-clicavel"
                    onClick={() => {
                      definirUi({ filtroPessoa: l.p.id });
                      navegar('/tarefas');
                    }}
                  >
                    <td>
                      <span className="pessoa-cel">
                        <Avatar id={l.p.id} nome={l.p.name} />
                        <span>
                          {l.p.name}
                          <small>{nomeDoPapel(l.p)}</small>
                        </span>
                      </span>
                    </td>
                    <td className="num">{l.abertas}</td>
                    <td className="num">{l.atrasadas ? <span className="selo selo-alerta">{l.atrasadas}</span> : 0}</td>
                    <td className="num">{l.feitas7}</td>
                    <td className="num">
                      {l.semFalar ? (
                        <span className="selo selo-falha">
                          <PhoneOff size={12} /> {l.semFalar}
                        </span>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="texto-suave">{l.ultima ? quandoFoi(l.ultima) : '—'}</td>
                    <td>
                      <ArrowRight size={16} className="texto-suave" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {porCliente.linhas.length > 0 && (
        <section className="painel">
          <header className="painel-cabeca">
            <h2>Demandas por cliente</h2>
            <span>clique num cliente para ver as demandas dele</span>
          </header>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th scope="col">Cliente</th>
                  <th scope="col" className="num">Em aberto</th>
                  <th scope="col" className="num">Atrasadas</th>
                  <th scope="col" className="num">Aguardando cliente</th>
                  <th scope="col" className="num">Concluídas (30 dias)</th>
                  <th scope="col"><span className="sr-only">Ação</span></th>
                </tr>
              </thead>
              <tbody>
                {porCliente.linhas.map((l) => (
                  <tr
                    key={l.c.id}
                    className="linha-clicavel"
                    onClick={() => {
                      definirUi({ filtroCliente: l.c.id });
                      navegar('/tarefas');
                    }}
                  >
                    <td>
                      <span className="pessoa-cel">
                        <span className="cliente-icone" aria-hidden="true">
                          <Store size={14} />
                        </span>
                        <span>{l.c.name}</span>
                      </span>
                    </td>
                    <td className="num">{l.abertas}</td>
                    <td className="num">{l.atrasadas ? <span className="selo selo-alerta">{l.atrasadas}</span> : 0}</td>
                    <td className="num">
                      {l.aguardando ? (
                        <span className="selo selo-aguardando">
                          <Hourglass size={12} /> {l.aguardando}
                        </span>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="num">{l.feitas30}</td>
                    <td>
                      <ArrowRight size={16} className="texto-suave" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {porCliente.semCliente > 0 && (
            <p className="painel-rodape texto-suave">
              {porCliente.semCliente} demanda{porCliente.semCliente === 1 ? '' : 's'} em aberto sem cliente.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
