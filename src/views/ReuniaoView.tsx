import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardCheck, PhoneOff, Plus, Printer, Trash2 } from 'lucide-react';
import type { Pessoa, Tarefa } from '../types';
import { criarTarefa, useEstado } from '../lib/store';
import { api, mensagemDeErro } from '../lib/api';
import { useCarregar } from '../lib/useCarregar';
import { toast } from '../lib/toast';
import { estaAtrasada } from '../lib/filtros';
import { dataCurta, dataLonga, diaDe, hoje, somarDias } from '../lib/datas';
import { Avatar, Carregando, Vazio } from '../components/Kit';
import { TaskRow } from '../components/TaskRow';
import { Kpi } from './DashboardView';

interface Reuniao {
  id: string;
  held_on: string;
  notes: string | null;
  created_at: string;
  created_by_name: string | null;
}

const porPrazo = (a: Tarefa, b: Tarefa) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999');

/**
 * Pauta da reunião de alinhamento: por gestor, o que foi concluído desde a última reunião,
 * o que está atrasado, o que vence até a próxima e onde não conseguiu falar. Os combinados
 * viram tarefas na hora, e registrar a reunião marca o início da próxima pauta.
 */
export function ReuniaoView() {
  const { tarefas, eu, pessoas, carregado } = useEstado();
  const { dados: hist, erro, setDados } = useCarregar(() => api.get<{ reunioes: Reuniao[] }>('/api/reunioes'));
  const base = hoje();
  const ultima = hist?.reunioes[0]?.held_on ?? null;
  const [desdeEscolhido, setDesde] = useState<string | null>(null);
  const desde = desdeEscolhido ?? (ultima && ultima < base ? ultima : somarDias(base, -7));
  const ate = somarDias(base, 7);

  const blocos = useMemo(() => {
    return pessoas
      .filter((p) => p.active && p.role === 'gestor')
      .map((p) => {
        const dela = tarefas.filter((t) => t.assignee_id === p.id && !t.parent_task_id);
        const abertas = dela.filter((t) => t.status !== 'done');
        const atrasadas = abertas.filter((t) => estaAtrasada(t, base)).sort(porPrazo);
        const proximas = abertas.filter((t) => t.due_date && t.due_date >= base && t.due_date <= ate).sort(porPrazo);
        const semFalar = abertas.filter((t) => t.last_attempt === 'fail' && !estaAtrasada(t, base));
        const concluidas = dela
          .filter((t) => t.status === 'done' && t.completed_at && diaDe(t.completed_at) >= desde)
          .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));
        const semPrazo = abertas.filter((t) => !t.due_date).length;
        return { p, atrasadas, proximas, semFalar, concluidas, semPrazo };
      })
      .sort((a, b) => b.atrasadas.length - a.atrasadas.length || a.p.name.localeCompare(b.p.name));
  }, [pessoas, tarefas, base, ate, desde]);

  if (!eu) return null;
  if (!carregado) return <Carregando />;

  const total = (k: 'atrasadas' | 'proximas' | 'concluidas' | 'semFalar') => blocos.reduce((n, b) => n + b[k].length, 0);

  return (
    <div className="reuniao">
      <section className="painel reuniao-topo">
        <div className="reuniao-periodo">
          <label className="campo">
            <span className="rotulo">Pauta desde</span>
            <input
              type="date"
              className="input"
              value={desde}
              max={base}
              onChange={(e) => e.target.value && setDesde(e.target.value)}
            />
          </label>
          <p className="campo-ajuda">
            {ultima
              ? `Última reunião registrada em ${dataCurta(ultima)}. `
              : 'Nenhuma reunião registrada ainda: a pauta pega os últimos 7 dias. '}
            O que vence vai até {dataCurta(ate)}.
          </p>
        </div>
        <button type="button" className="btn btn-quieto nao-imprimir" onClick={() => window.print()}>
          <Printer size={16} /> Imprimir pauta
        </button>
      </section>

      <div className="so-imprimir reuniao-cabeca-impressa">
        <strong>Reunião de alinhamento · {dataLonga(base)}</strong>
        <span>
          Pauta desde {dataCurta(desde)} · vencimentos até {dataCurta(ate)}
        </span>
      </div>

      <div className="kpis">
        <Kpi icone={<AlertTriangle size={16} />} rotulo="Atrasadas" valor={total('atrasadas')} tom={total('atrasadas') ? 'alerta' : undefined} />
        <Kpi icone={<CheckCircle2 size={16} />} rotulo={`Concluídas desde ${dataCurta(desde)}`} valor={total('concluidas')} tom="ok" />
        <Kpi icone={<CalendarDays size={16} />} rotulo="Vencem até a próxima" valor={total('proximas')} />
        <Kpi icone={<PhoneOff size={16} />} rotulo="Sem conseguir falar" valor={total('semFalar')} />
      </div>

      {blocos.length === 0 ? (
        <Vazio titulo="Nenhum gestor cadastrado" texto="Cadastre os gestores em Equipe para montar a pauta." />
      ) : (
        blocos.map((b) => <BlocoGestor key={b.p.id} {...b} desde={desde} base={base} />)
      )}

      <RegistrarReuniao
        base={base}
        aoRegistrar={(reunioes) => {
          setDados({ reunioes });
          setDesde(null);
        }}
      />

      {erro ? (
        <p className="erro-form">{erro}</p>
      ) : (
        hist &&
        hist.reunioes.length > 0 && (
          <section className="painel nao-imprimir">
            <header className="painel-cabeca">
              <h2>Reuniões anteriores</h2>
              <span>{hist.reunioes.length} registrada{hist.reunioes.length === 1 ? '' : 's'}</span>
            </header>
            <ul className="reuniao-historico">
              {hist.reunioes.map((r) => (
                <li key={r.id}>
                  <div className="reuniao-historico-cabeca">
                    <strong>{dataLonga(r.held_on)}</strong>
                    <span className="texto-suave">{r.created_by_name ? `por ${r.created_by_name}` : ''}</span>
                    <button
                      type="button"
                      className="btn btn-p btn-quieto texto-perigo"
                      aria-label={`Apagar a reunião de ${dataCurta(r.held_on)}`}
                      title="Apagar registro"
                      onClick={async () => {
                        if (!confirm(`Apagar o registro da reunião de ${dataCurta(r.held_on)}? As tarefas não mudam.`)) return;
                        try {
                          setDados(await api.delete<{ reunioes: Reuniao[] }>(`/api/reunioes/${r.id}`));
                        } catch (e) {
                          toast.erro(mensagemDeErro(e));
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  {r.notes ? <p className="reuniao-notas">{r.notes}</p> : <p className="texto-suave">Sem anotações.</p>}
                </li>
              ))}
            </ul>
          </section>
        )
      )}
    </div>
  );
}

function BlocoGestor({
  p,
  atrasadas,
  proximas,
  semFalar,
  concluidas,
  semPrazo,
  desde,
  base,
}: {
  p: Pessoa;
  atrasadas: Tarefa[];
  proximas: Tarefa[];
  semFalar: Tarefa[];
  concluidas: Tarefa[];
  semPrazo: number;
  desde: string;
  base: string;
}) {
  const { eu, pessoas } = useEstado();
  if (!eu) return null;
  const nada = !atrasadas.length && !proximas.length && !semFalar.length && !concluidas.length;
  return (
    <section className="painel pauta-gestor">
      <header className="painel-cabeca">
        <h2>
          <Avatar id={p.id} nome={p.name} /> {p.name}
        </h2>
        <span className="pauta-placar">
          {atrasadas.length > 0 && <span className="selo selo-alerta">{atrasadas.length} atrasada{atrasadas.length === 1 ? '' : 's'}</span>}
          <span className="selo selo-ok">
            {concluidas.length} concluída{concluidas.length === 1 ? '' : 's'}
          </span>
          {semPrazo > 0 && <span className="selo">{semPrazo} sem prazo</span>}
        </span>
      </header>

      {nada && <p className="texto-suave">Nada para cobrar: sem atrasos, sem vencimentos na semana e nada concluído no período.</p>}
      <Grupo titulo="Atrasadas" tom="alerta" tarefas={atrasadas} eu={eu} pessoas={pessoas} />
      <Grupo titulo={`Vencem até ${dataCurta(somarDias(base, 7))}`} tarefas={proximas} eu={eu} pessoas={pessoas} />
      <Grupo titulo="Não conseguiu falar" tom="falha" tarefas={semFalar} eu={eu} pessoas={pessoas} />
      <Grupo titulo={`Concluídas desde ${dataCurta(desde)}`} tom="ok" tarefas={concluidas} eu={eu} pessoas={pessoas} />

      <NovoCombinado gestor={p} base={base} />
    </section>
  );
}

function Grupo({
  titulo,
  tarefas,
  tom,
  eu,
  pessoas,
}: {
  titulo: string;
  tarefas: Tarefa[];
  tom?: 'alerta' | 'ok' | 'falha';
  eu: NonNullable<ReturnType<typeof useEstado>['eu']>;
  pessoas: Pessoa[];
}) {
  if (!tarefas.length) return null;
  return (
    <div className={`pauta-grupo ${tom ? `pauta-${tom}` : ''}`}>
      <h3>
        {titulo} <span className="num">{tarefas.length}</span>
      </h3>
      <div className="cartao-lista cartao-lista-plana">
        {tarefas.map((t) => (
          <TaskRow key={t.id} t={t} eu={eu} pessoas={pessoas} />
        ))}
      </div>
    </div>
  );
}

/** Combinado da reunião: vira tarefa do gestor na hora, com prazo. */
function NovoCombinado({ gestor, base }: { gestor: Pessoa; base: string }) {
  const [titulo, setTitulo] = useState('');
  const [prazo, setPrazo] = useState(somarDias(base, 7));
  const [salvando, setSalvando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const t = titulo.trim();
    if (!t) return;
    setSalvando(true);
    const nova = await criarTarefa({ title: t, assignee_id: gestor.id, due_date: prazo || null, status: 'todo' });
    setSalvando(false);
    if (nova) {
      setTitulo('');
      toast.ok(`Combinado passado para ${gestor.name.split(' ')[0]}.`);
    }
  };
  return (
    <form className="combinado nao-imprimir" onSubmit={enviar}>
      <ClipboardCheck size={16} aria-hidden="true" className="texto-suave" />
      <input
        className="input"
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder={`Novo combinado para ${gestor.name.split(' ')[0]}…`}
        maxLength={200}
        aria-label={`Novo combinado para ${gestor.name}`}
      />
      <input type="date" className="input combinado-prazo" value={prazo} min={base} onChange={(e) => setPrazo(e.target.value)} aria-label="Prazo do combinado" />
      <button type="submit" className="btn btn-acao" disabled={salvando || !titulo.trim()}>
        <Plus size={16} /> Combinar
      </button>
    </form>
  );
}

function RegistrarReuniao({ base, aoRegistrar }: { base: string; aoRegistrar: (r: Reuniao[]) => void }) {
  const [notas, setNotas] = useState('');
  const [dia, setDia] = useState(base);
  const [salvando, setSalvando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setSalvando(true);
    try {
      const r = await api.post<{ reunioes: Reuniao[] }>('/api/reunioes', { held_on: dia, notes: notas });
      setNotas('');
      aoRegistrar(r.reunioes);
      toast.ok('Reunião registrada. A próxima pauta começa a contar desta data.');
    } catch (err) {
      toast.erro(mensagemDeErro(err));
    } finally {
      setSalvando(false);
    }
  };
  return (
    <form className="painel nao-imprimir" onSubmit={enviar}>
      <header className="painel-cabeca">
        <h2>Registrar a reunião</h2>
        <span>a próxima pauta começa a contar desta data</span>
      </header>
      <label className="campo">
        <span className="rotulo">Anotações e combinados gerais</span>
        <textarea
          className="textarea"
          rows={4}
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Decisões, recados para a equipe, o que ficou para a próxima…"
          maxLength={5000}
        />
      </label>
      <div className="form-acoes">
        <input type="date" className="input combinado-prazo" value={dia} max={base} onChange={(e) => setDia(e.target.value)} aria-label="Data da reunião" />
        <button type="submit" className="btn btn-acao" disabled={salvando}>
          <ClipboardCheck size={16} /> {salvando ? 'Registrando…' : 'Registrar reunião'}
        </button>
      </div>
    </form>
  );
}
