import { useMemo, useState } from 'react';
import { ArrowRight, Hourglass, PhoneOff, Store } from 'lucide-react';
import { nomeDoPapel, type Tarefa } from '../types';
import { useEstado } from '../lib/store';
import { definirUi, useUi } from '../lib/ui';
import { navegar } from '../lib/router';
import { daPessoa, estaAtrasada } from '../lib/filtros';
import { SEMANA_CURTA, diaDaSemana, diaDe, dataCurta, hoje, quandoFoi, somarDias } from '../lib/datas';
import { Avatar, Carregando, Instrumentos, Vazio } from '../components/Kit';
import { TaskRow } from '../components/TaskRow';

export function DashboardView() {
  const { tarefas, eu, pessoas, clientes, carregado } = useEstado();
  const { filtroPessoa, filtroCliente } = useUi();
  const base = hoje();

  const dados = useMemo(() => {
    const minhas = daPessoa(tarefas, filtroPessoa, eu, filtroCliente);
    const abertas = minhas.filter((t) => t.status !== 'done');
    const atrasadas = abertas.filter((t) => estaAtrasada(t, base));
    const diaFeita = (t: Tarefa) => (t.status === 'done' && t.completed_at ? diaDe(t.completed_at) : null);
    const feitasHoje = minhas.filter((t) => diaFeita(t) === base).length;
    const inicioSemana = somarDias(base, -6);
    // Entregas da semana: das tarefas com prazo nos últimos 7 dias, quantas foram concluídas
    const comPrazoNaSemana = minhas.filter((t) => t.due_date && t.due_date >= inicioSemana && t.due_date <= base);
    const entregues = comPrazoNaSemana.filter((t) => t.status === 'done').length;
    const dias = Array.from({ length: 7 }, (_, i) => {
      const dia = somarDias(inicioSemana, i);
      return { dia, n: minhas.filter((t) => diaFeita(t) === dia).length };
    });
    const atencao = abertas
      .filter((t) => estaAtrasada(t, base) || t.last_attempt === 'fail')
      .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
      .slice(0, 8);
    const aguardando = abertas.filter((t) => t.status === 'waiting').length;
    return { abertas, atrasadas, aguardando, feitasHoje, comPrazoNaSemana, entregues, dias, atencao };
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

  const pct = dados.comPrazoNaSemana.length ? Math.round((dados.entregues / dados.comPrazoNaSemana.length) * 100) : null;

  return (
    <div className="dashboard">
      <div className="placar">
        {/* O número que manda na tela: o único bloco na cor de ação. */}
        <section className="placar-destaque" aria-labelledby="placar-rotulo">
          <p className="sobrelinha" id="placar-rotulo">
            Atrasadas
          </p>
          <strong className="placar-numero num">{dados.atrasadas.length}</strong>
          <p className="placar-contexto">
            {dados.atrasadas.length ? `de ${dados.abertas.length} em aberto` : `Nada atrasado. ${dados.abertas.length} em aberto.`}
            {dados.aguardando > 0 && ` · ${dados.aguardando} aguardando cliente`}
          </p>
          {dados.atrasadas.length > 0 && (
            <button type="button" className="placar-acao" onClick={() => navegar('/hoje')}>
              Cobrar as atrasadas <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
        </section>

        <section className="painel">
          <header className="painel-cabeca">
            <h2>Pede atenção</h2>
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
        </section>
      </div>

      <div className="dash-grade">
        <section className="painel">
          <header className="painel-cabeca">
            <h2>Tarefas concluídas por dia</h2>
            <span>últimos 7 dias</span>
          </header>
          <GraficoSemana dias={dados.dias} base={base} />
        </section>

        <section className="painel">
          <header className="painel-cabeca">
            <h2>A semana</h2>
          </header>
          <Instrumentos
            coluna
            rotulo="Números da semana"
            itens={[
              {
                rotulo: 'Entregas no prazo',
                valor: pct === null ? '—' : `${pct}%`,
                detalhe: dados.comPrazoNaSemana.length ? `${dados.entregues} de ${dados.comPrazoNaSemana.length} com prazo` : 'nenhuma com prazo',
              },
              { rotulo: 'Concluídas hoje', valor: dados.feitasHoje },
              { rotulo: 'Em aberto', valor: dados.abertas.length },
              { rotulo: 'Aguardando cliente', valor: dados.aguardando, detalhe: dados.aguardando ? 'fora da cobrança' : undefined },
            ]}
          />
        </section>
      </div>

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
                      navegar('/todas');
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
                      navegar('/todas');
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

/** Colunas finas (≤24px), topo arredondado, base reta, grade discreta, valor no hover e na tabela. */
function GraficoSemana({ dias, base }: { dias: { dia: string; n: number }[]; base: string }) {
  const [foco, setFoco] = useState<number | null>(null);
  const L = 560;
  const A = 220;
  const margem = { t: 22, d: 8, b: 30, e: 30 };
  const larguraUtil = L - margem.e - margem.d;
  const alturaUtil = A - margem.t - margem.b;
  const max = Math.max(...dias.map((d) => d.n), 0);
  const topo = Math.max(4, Math.ceil(max / 4) * 4);
  const ticks = [0, topo / 4, topo / 2, (3 * topo) / 4, topo];
  const faixa = larguraUtil / dias.length;
  const barra = Math.min(24, faixa * 0.55);
  const y = (v: number) => margem.t + alturaUtil - (v / topo) * alturaUtil;
  const idxMax = dias.reduce((m, d, i) => (d.n > dias[m].n ? i : m), 0);
  const total = dias.reduce((s, d) => s + d.n, 0);

  return (
    <div className="grafico">
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={`Tarefas concluídas por dia nos últimos 7 dias: ${total} no total`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={margem.e} x2={L - margem.d} y1={y(v)} y2={y(v)} className="grafico-grade" />
            <text x={margem.e - 8} y={y(v)} dy="0.32em" textAnchor="end" className="grafico-eixo">
              {v}
            </text>
          </g>
        ))}
        {dias.map((d, i) => {
          const cx = margem.e + faixa * i + faixa / 2;
          const h = Math.max(0, y(0) - y(d.n));
          const x = cx - barra / 2;
          const r = Math.min(4, h, barra / 2);
          const caminho =
            h > 0
              ? `M${x},${y(0)} V${y(d.n) + r} Q${x},${y(d.n)} ${x + r},${y(d.n)} H${x + barra - r} Q${x + barra},${y(d.n)} ${x + barra},${y(d.n) + r} V${y(0)} Z`
              : '';
          const rotular = d.n > 0 && (i === idxMax || d.dia === base);
          return (
            <g
              key={d.dia}
              onMouseEnter={() => setFoco(i)}
              onMouseLeave={() => setFoco(null)}
              onFocus={() => setFoco(i)}
              onBlur={() => setFoco(null)}
              tabIndex={0}
              aria-label={`${SEMANA_CURTA[diaDaSemana(d.dia)]} ${dataCurta(d.dia)}: ${d.n} concluída(s)`}
            >
              <rect x={cx - faixa / 2} y={margem.t} width={faixa} height={alturaUtil} className={`grafico-alvo ${foco === i ? 'on' : ''}`} />
              {caminho && <path d={caminho} className={`grafico-barra ${d.dia === base ? 'hoje' : ''}`} />}
              {rotular && (
                <text x={cx} y={y(d.n) - 6} textAnchor="middle" className="grafico-valor">
                  {d.n}
                </text>
              )}
              <text x={cx} y={A - 10} textAnchor="middle" className={`grafico-eixo ${d.dia === base ? 'forte' : ''}`}>
                {d.dia === base ? 'Hoje' : SEMANA_CURTA[diaDaSemana(d.dia)]}
              </text>
            </g>
          );
        })}
      </svg>
      {foco !== null && (
        <div className="grafico-dica" style={{ left: `${((margem.e + faixa * foco + faixa / 2) / L) * 100}%` }} role="status">
          <strong>{dias[foco].n}</strong> concluída{dias[foco].n === 1 ? '' : 's'}
          <small>
            {SEMANA_CURTA[diaDaSemana(dias[foco].dia)]}, {dataCurta(dias[foco].dia)}
          </small>
        </div>
      )}
      <table className="sr-only">
        <caption>Tarefas concluídas por dia</caption>
        <tbody>
          {dias.map((d) => (
            <tr key={d.dia}>
              <th scope="row">{dataCurta(d.dia)}</th>
              <td>{d.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
