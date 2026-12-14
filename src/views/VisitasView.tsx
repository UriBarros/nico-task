import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ClipboardPaste, Plus, Repeat, X } from 'lucide-react';
import type { Pessoa, Repeticao, SituacaoVisita, Turno, Visita } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { carregarTudo, clientePorNome, useEstado } from '../lib/store';
import { definirUi, useUi } from '../lib/ui';
import { toast } from '../lib/toast';
import { MESES_LONGOS, dataCurta, dataLonga, diaDaSemana, hoje, quandoFoi, somarDias } from '../lib/datas';
import { primeiroNome } from '../lib/rotulos';
import { Avatar, Carregando, ListaClientes, Modal, Vazio } from '../components/Kit';

// Estrutura dominante: a agenda em tabela, dia em linha e manhã / tarde / noite em coluna.
// Por quê: é o desenho da aba "Agenda de Visita" das planilhas, e visita se marca por dia e turno.

const TURNOS: { id: Turno; nome: string }[] = [
  { id: 'manha', nome: 'Manhã' },
  { id: 'tarde', nome: 'Tarde' },
  { id: 'noite', nome: 'Noite' },
];
const NOME_TURNO: Record<Turno, string> = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };
const SITUACOES: { id: SituacaoVisita; nome: string }[] = [
  { id: 'planned', nome: 'Agendada' },
  { id: 'done', nome: 'Feita' },
  { id: 'missed', nome: 'Não aconteceu' },
];
const SEMANA_NOME = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ORDINAL = ['', '1ª', '2ª', '3ª', '4ª', 'última'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

type Modo = 'semana' | 'mes';

/** Segunda-feira da semana da data. */
const segundaDe = (ymd: string) => somarDias(ymd, -((diaDaSemana(ymd) + 6) % 7));
const ultimoDoMes = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const semanaDoMes = (ymd: string) => {
  const d = Number(ymd.slice(8, 10));
  return d + 7 > Number(ultimoDoMes(ymd.slice(0, 7)).slice(8, 10)) ? 5 : Math.ceil(d / 7);
};
const curta = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MESES_CURTOS[Number(ymd.slice(5, 7)) - 1]}`;

export function rotuloRepeticao(rule: Repeticao, dia: string) {
  if (rule === 'semanal') return `Toda ${SEMANA_NOME[diaDaSemana(dia)].toLowerCase()}`;
  if (rule === 'quinzenal') return `A cada 2 semanas (${SEMANA_NOME[diaDaSemana(dia)].toLowerCase()})`;
  return `Todo mês, na ${ORDINAL[semanaDoMes(dia)]} ${SEMANA_NOME[diaDaSemana(dia)].toLowerCase()}`;
}

type Edicao = { visita: Visita } | { nova: { day: string; shift: Turno } };

export function VisitasView() {
  const { eu, pessoas } = useEstado();
  const { filtroPessoa, filtroCliente } = useUi();
  const base = hoje();
  const [modo, setModo] = useState<Modo>('semana');
  const [ancora, setAncora] = useState(base);
  const [visitas, setVisitas] = useState<Visita[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [importando, setImportando] = useState(false);

  const ehCeo = eu?.role === 'ceo';
  const de = modo === 'semana' ? segundaDe(ancora) : `${ancora.slice(0, 7)}-01`;
  const ate = modo === 'semana' ? somarDias(de, 6) : ultimoDoMes(ancora.slice(0, 7));
  const pessoaFiltro = ehCeo ? filtroPessoa : 'todos';

  const carregar = useCallback(async () => {
    try {
      const q = new URLSearchParams({ de, ate, pessoa: pessoaFiltro });
      const r = await api.get<{ visitas: Visita[] }>(`/api/visitas?${q}`);
      setVisitas(r.visitas);
      setErro(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, [de, ate, pessoaFiltro]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const filtradas = useMemo(
    () => (visitas ?? []).filter((v) => filtroCliente === 'todos' || v.client_id === filtroCliente),
    [visitas, filtroCliente],
  );

  const dias = useMemo(() => {
    const comVisita = new Set(filtradas.map((v) => v.day));
    const lista: string[] = [];
    for (let d = de; d <= ate; d = somarDias(d, 1)) {
      // Semana: segunda a sábado sempre, domingo só com visita. Mês: só os dias com visita (como a planilha).
      if (modo === 'semana' ? diaDaSemana(d) !== 0 || comVisita.has(d) : comVisita.has(d)) lista.push(d);
    }
    return lista;
  }, [de, ate, modo, filtradas]);

  if (!eu) return null;

  const mover = (n: number) => {
    if (modo === 'semana') setAncora(somarDias(ancora, 7 * n));
    else {
      const [y, m] = ancora.split('-').map(Number);
      setAncora(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10));
    }
  };
  const titulo =
    modo === 'semana'
      ? `${curta(de)} – ${curta(ate)}`
      : `${MESES_LONGOS[Number(ancora.slice(5, 7)) - 1]}`;
  const ano = (modo === 'semana' ? ate : ancora).slice(0, 4);
  const equipeToda = ehCeo && filtroPessoa === 'todos';
  const doDiaTurno = (d: string, t: Turno) => filtradas.filter((v) => v.day === d && v.shift === t);
  const feitas = filtradas.filter((v) => v.status === 'done').length;

  return (
    <div className="visitas-view">
      <div className="visitas-barra">
        <div className="calendario-nav">
          <button type="button" className="icone-btn" onClick={() => mover(-1)} aria-label={modo === 'semana' ? 'Semana anterior' : 'Mês anterior'}>
            <ChevronLeft size={18} />
          </button>
          <h2>
            {titulo} <span>{ano}</span>
          </h2>
          <button type="button" className="icone-btn" onClick={() => mover(1)} aria-label={modo === 'semana' ? 'Próxima semana' : 'Próximo mês'}>
            <ChevronRight size={18} />
          </button>
          <button type="button" className="btn btn-p btn-quieto" onClick={() => setAncora(base)}>
            Hoje
          </button>
        </div>
        <div className="visitas-acoes">
          <div className="segmentado" role="group" aria-label="Período">
            <button type="button" className={`segmento ${modo === 'semana' ? 'on' : ''}`} aria-pressed={modo === 'semana'} onClick={() => setModo('semana')}>
              Semana
            </button>
            <button type="button" className={`segmento ${modo === 'mes' ? 'on' : ''}`} aria-pressed={modo === 'mes'} onClick={() => setModo('mes')}>
              Mês
            </button>
          </div>
          <button type="button" className="btn btn-p btn-quieto" onClick={() => setImportando(true)}>
            <ClipboardPaste size={15} /> Importar da planilha
          </button>
          <button type="button" className="btn btn-p btn-acao" onClick={() => setEdicao({ nova: { day: base < de || base > ate ? de : base, shift: 'manha' } })}>
            <Plus size={15} /> Nova visita
          </button>
        </div>
      </div>

      {erro && <p className="erro-form">{erro}</p>}
      {!visitas && !erro ? (
        <Carregando />
      ) : dias.length === 0 ? (
        <Vazio
          titulo={modo === 'mes' ? 'Nenhuma visita neste mês' : 'Nenhuma visita nesta semana'}
          texto="As visitas marcadas aparecem aqui por dia e turno. Marque uma nova ou traga a agenda da planilha."
        >
          <button type="button" className="btn btn-acao" onClick={() => setEdicao({ nova: { day: de < base && base <= ate ? base : de, shift: 'manha' } })}>
            <Plus size={15} /> Nova visita
          </button>
        </Vazio>
      ) : (
        <div className="visitas-agenda" role="table" aria-label="Agenda de visitas">
          <div className="vis-linha vis-cabeca" role="row">
            <span role="columnheader">Dia</span>
            {TURNOS.map((t) => (
              <span key={t.id} role="columnheader">
                {t.nome}
              </span>
            ))}
          </div>
          {dias.map((d) => (
            <div key={d} className={`vis-linha ${d === base ? 'hoje' : ''} ${d < base ? 'passado' : ''}`} role="row">
              <div className="vis-dia" role="rowheader">
                <strong>{SEMANA_NOME[diaDaSemana(d)]}</strong>
                <span className="num">{dataCurta(d)}</span>
                {d === base && <span className="vis-hoje">Hoje</span>}
              </div>
              {TURNOS.map((t) => {
                const lista = doDiaTurno(d, t.id);
                return (
                  <div key={t.id} className="vis-celula" role="cell">
                    <span className="vis-turno-rotulo">{t.nome}</span>
                    {lista.map((v) => (
                      <ChipVisita key={v.id} v={v} pessoas={pessoas} mostrarPessoa={equipeToda} aoAbrir={() => setEdicao({ visita: v })} />
                    ))}
                    <button
                      type="button"
                      className="vis-add"
                      onClick={() => setEdicao({ nova: { day: d, shift: t.id } })}
                      aria-label={`Nova visita: ${dataLonga(d)}, ${t.nome.toLowerCase()}`}
                      title="Nova visita neste turno"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {visitas && filtradas.length > 0 && (
        <p className="visitas-rodape num">
          {filtradas.length} visita{filtradas.length === 1 ? '' : 's'} {modo === 'semana' ? 'na semana' : 'no mês'} · {feitas} feita{feitas === 1 ? '' : 's'}
        </p>
      )}

      {edicao && (
        <FormVisita
          edicao={edicao}
          aoFechar={() => setEdicao(null)}
          aoSalvar={() => {
            setEdicao(null);
            void carregar();
          }}
        />
      )}
      {importando && (
        <ImportarVisitas
          aoFechar={() => setImportando(false)}
          aoImportar={(gestorId, primeiroDia) => {
            setImportando(false);
            if (ehCeo && filtroPessoa !== 'todos' && filtroPessoa !== gestorId) definirUi({ filtroPessoa: gestorId });
            if (primeiroDia) setAncora(primeiroDia);
            void carregar();
            void carregarTudo({ silencioso: true });
          }}
        />
      )}
    </div>
  );
}

function ChipVisita({ v, pessoas, mostrarPessoa, aoAbrir }: { v: Visita; pessoas: Pessoa[]; mostrarPessoa: boolean; aoAbrir: () => void }) {
  const pessoa = pessoas.find((p) => p.id === v.user_id);
  const situacao = SITUACOES.find((s) => s.id === v.status)?.nome;
  return (
    <button
      type="button"
      className={`vis-chip st-${v.status}`}
      onClick={aoAbrir}
      title={[v.client_name, v.notes, situacao, v.serie && rotuloRepeticao(v.serie.rule, v.day)].filter(Boolean).join(' · ')}
    >
      {mostrarPessoa && pessoa && <Avatar id={pessoa.id} nome={pessoa.name} />}
      <span className="vis-chip-texto">
        <span className="vis-chip-nome">
          {v.status === 'done' && <Check size={13} aria-label="Feita" />}
          {v.status === 'missed' && <X size={13} aria-label="Não aconteceu" />}
          {v.client_name ?? 'Sem cliente'}
          {v.serie && <Repeat size={12} className="vis-chip-rep" aria-label="Repete" />}
        </span>
        {(v.notes || (mostrarPessoa && pessoa)) && (
          <small>{[mostrarPessoa && pessoa ? primeiroNome(pessoa.name) : null, v.notes].filter(Boolean).join(' · ')}</small>
        )}
      </span>
    </button>
  );
}

// ─── Criar / editar ─────────────────────────────────────────────────────────
function FormVisita({ edicao, aoFechar, aoSalvar }: { edicao: Edicao; aoFechar: () => void; aoSalvar: () => void }) {
  const { eu, pessoas, clientes } = useEstado();
  const { filtroPessoa, filtroCliente } = useUi();
  const v = 'visita' in edicao ? edicao.visita : null;
  const ehCeo = eu?.role === 'ceo';
  const ativos = pessoas.filter((p) => p.active);
  const gestorInicial = v?.user_id ?? (ehCeo && filtroPessoa !== 'todos' ? filtroPessoa : (ativos.find((p) => p.role === 'gestor')?.id ?? eu?.id ?? ''));
  const [gestor, setGestor] = useState(ehCeo ? gestorInicial : (eu?.id ?? ''));
  const [cliente, setCliente] = useState(v?.client_name ?? clientes.find((c) => c.id === filtroCliente)?.name ?? '');
  const [dia, setDia] = useState(v?.day ?? ('nova' in edicao ? edicao.nova.day : hoje()));
  const [turno, setTurno] = useState<Turno>(v?.shift ?? ('nova' in edicao ? edicao.nova.shift : 'manha'));
  const [notas, setNotas] = useState(v?.notes ?? '');
  const [situacao, setSituacao] = useState<SituacaoVisita>(v?.status ?? 'planned');
  const [repetir, setRepetir] = useState<'nao' | Repeticao>('nao');
  const [ate, setAte] = useState('');
  const [nasProximas, setNasProximas] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const idLista = useId();

  const salvar = async () => {
    if (!cliente.trim()) return setErro('Informe o cliente / loja.');
    if (!dia) return setErro('Informe a data.');
    setSalvando(true);
    try {
      const clientId = await clientePorNome(cliente);
      if (!clientId) return;
      if (v) {
        await api.patch(`/api/visitas/${v.id}`, {
          ...(ehCeo ? { user_id: gestor } : {}),
          client_id: clientId,
          day: dia,
          shift: turno,
          notes: notas.trim() || null,
          status: situacao,
          aplicarNasProximas: Boolean(v.series_id && nasProximas),
        });
        toast.ok('Visita salva.');
      } else {
        const r = await api.post<{ criadas: number }>('/api/visitas', {
          user_id: gestor,
          client_id: clientId,
          day: dia,
          shift: turno,
          notes: notas.trim() || null,
          repetir,
          ate: repetir !== 'nao' && ate ? ate : null,
        });
        toast.ok(r.criadas > 1 ? `${r.criadas} visitas marcadas (a repetição continua sozinha).` : 'Visita marcada.');
      }
      aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };

  const excluir = async (proximas: boolean) => {
    if (!v) return;
    try {
      const r = await api.delete<{ apagadas: number }>(`/api/visitas/${v.id}${proximas ? '?proximas=1' : ''}`);
      toast.ok(r.apagadas > 1 ? `${r.apagadas} visitas excluídas.` : 'Visita excluída.');
      aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };

  return (
    <Modal titulo={v ? 'Visita' : 'Nova visita'} aoFechar={aoFechar}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        {v && (
          <div className="campo">
            <span className="rotulo">Situação</span>
            <div className="segmentado" role="group" aria-label="Situação da visita">
              {SITUACOES.map((s) => (
                <button key={s.id} type="button" className={`segmento ${situacao === s.id ? 'on' : ''}`} aria-pressed={situacao === s.id} onClick={() => setSituacao(s.id)}>
                  {s.nome}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grade-2">
          {ehCeo && (
            <label className="campo">
              <span className="rotulo">Gestor</span>
              <select className="select" value={gestor} onChange={(e) => setGestor(e.target.value)}>
                {ativos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === eu?.id ? `${p.name} (eu)` : p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="campo">
            <span className="rotulo">Cliente / loja</span>
            <input
              autoFocus={!v}
              className="input"
              list={idLista}
              value={cliente}
              maxLength={80}
              placeholder="Ex.: nome da loja"
              onChange={(e) => {
                setCliente(e.target.value);
                setErro('');
              }}
            />
            <ListaClientes id={idLista} />
          </label>
          <label className="campo">
            <span className="rotulo">Data</span>
            <input type="date" className="input" value={dia} onChange={(e) => setDia(e.target.value)} required />
          </label>
          <div className="campo">
            <span className="rotulo">Turno</span>
            <div className="segmentado" role="group" aria-label="Turno">
              {TURNOS.map((t) => (
                <button key={t.id} type="button" className={`segmento ${turno === t.id ? 'on' : ''}`} aria-pressed={turno === t.id} onClick={() => setTurno(t.id)}>
                  {t.nome}
                </button>
              ))}
            </div>
          </div>
        </div>
        <label className="campo">
          <span className="rotulo">Observação (opcional)</span>
          <input className="input" value={notas} maxLength={500} placeholder="Ex.: escritório, a partir das 17h" onChange={(e) => setNotas(e.target.value)} />
        </label>

        {!v && (
          <div className="grade-2">
            <label className="campo">
              <span className="rotulo">Repetir</span>
              <select className="select" value={repetir} onChange={(e) => setRepetir(e.target.value as 'nao' | Repeticao)}>
                <option value="nao">Não repete</option>
                {dia && <option value="semanal">{rotuloRepeticao('semanal', dia)}</option>}
                {dia && <option value="quinzenal">{rotuloRepeticao('quinzenal', dia)}</option>}
                {dia && <option value="mensal">{rotuloRepeticao('mensal', dia)}</option>}
              </select>
            </label>
            {repetir !== 'nao' && (
              <label className="campo">
                <span className="rotulo">Até (opcional)</span>
                <input type="date" className="input" value={ate} min={dia} onChange={(e) => setAte(e.target.value)} />
              </label>
            )}
          </div>
        )}
        {v?.serie && (
          <label className="vis-proximas">
            <input type="checkbox" checked={nasProximas} onChange={(e) => setNasProximas(e.target.checked)} />
            <span>
              Mudar gestor, cliente, turno e observação também nas próximas
              <small>{rotuloRepeticao(v.serie.rule, v.day)}</small>
            </span>
          </label>
        )}

        {erro && <p className="erro-form">{erro}</p>}

        {v && ehCeo && <HistoricoVisita id={v.id} />}

        {confirmarExclusao && v ? (
          <div className="vis-confirmar">
            <p>{v.series_id ? 'Excluir só esta visita ou esta e as próximas da repetição?' : 'Excluir esta visita?'}</p>
            <div className="form-acoes">
              <button type="button" className="btn btn-quieto" onClick={() => setConfirmarExclusao(false)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-perigo" onClick={() => void excluir(false)}>
                {v.series_id ? 'Só esta' : 'Excluir'}
              </button>
              {v.series_id && (
                <button type="button" className="btn btn-perigo" onClick={() => void excluir(true)}>
                  Esta e as próximas
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="form-acoes">
            {v && (
              <button type="button" className="btn btn-quieto vis-excluir" onClick={() => setConfirmarExclusao(true)}>
                Excluir
              </button>
            )}
            <button type="button" className="btn btn-quieto" onClick={aoFechar}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-acao" disabled={salvando}>
              {v ? 'Salvar' : 'Marcar visita'}
            </button>
          </div>
        )}
      </form>
    </Modal>
  );
}

/** Quem marcou e o que mudou na visita (só Diretor e Desenvolvedor). Carrega ao abrir. */
function HistoricoVisita({ id }: { id: string }) {
  const [linhas, setLinhas] = useState<{ created_at: string; author_name: string | null; texto: string }[] | null>(null);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    if (!aberto || linhas) return;
    api
      .get<{ historico: { created_at: string; author_name: string | null; texto: string }[] }>(`/api/visitas/${id}/historico`)
      .then((r) => setLinhas(r.historico))
      .catch(() => setLinhas([]));
  }, [aberto, linhas, id]);
  return (
    <details className="vis-historico" onToggle={(e) => setAberto((e.target as HTMLDetailsElement).open)}>
      <summary>Histórico</summary>
      {!linhas ? (
        <p className="campo-ajuda">Carregando…</p>
      ) : (
        <ol>
          {linhas.map((l, i) => (
            <li key={i}>
              <strong>{l.author_name ?? 'Alguém'}</strong> {l.texto} · <time dateTime={l.created_at}>{quandoFoi(l.created_at)}</time>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

// ─── Importar da planilha ───────────────────────────────────────────────────
interface Previa {
  lidas: number;
  novas: { day: string; shift: Turno; cliente: string; notes: string }[];
  passadas: number;
  repetidas: number;
  clientesNovos: string[];
  gravadas: number;
}

function ImportarVisitas({ aoFechar, aoImportar }: { aoFechar: () => void; aoImportar: (gestorId: string, primeiroDia: string | null) => void }) {
  const { eu, pessoas } = useEstado();
  const { filtroPessoa } = useUi();
  const ehCeo = eu?.role === 'ceo';
  const ativos = pessoas.filter((p) => p.active);
  const [gestor, setGestor] = useState(
    ehCeo ? (filtroPessoa !== 'todos' ? filtroPessoa : (ativos.find((p) => p.role === 'gestor')?.id ?? eu?.id ?? '')) : (eu?.id ?? ''),
  );
  const [texto, setTexto] = useState('');
  const [desde, setDesde] = useState(hoje());
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');

  const enviar = async (simular: boolean) => {
    setOcupado(true);
    setErro('');
    try {
      const r = await api.post<Previa>('/api/visitas/importar', { user_id: gestor, texto, desde, simular });
      if (simular) setPrevia(r);
      else {
        toast.ok(`${r.gravadas} visita${r.gravadas === 1 ? '' : 's'} importada${r.gravadas === 1 ? '' : 's'}.`);
        aoImportar(gestor, r.novas[0]?.day ?? null);
      }
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };

  const nomeGestor = ativos.find((p) => p.id === gestor)?.name ?? '';

  return (
    <Modal titulo="Importar da planilha" aoFechar={aoFechar} largura={620}>
      <div className="form">
        <p className="campo-ajuda">
          Na planilha, abra a aba da agenda de visitas, selecione as linhas (com o cabeçalho DATA, DIA, MANHÃ, TARDE, NOITE), copie com Ctrl+C e cole aqui.
          Visitas que já estão no to-do não entram de novo.
        </p>
        <div className="grade-2">
          {ehCeo && (
            <label className="campo">
              <span className="rotulo">Agenda de</span>
              <select
                className="select"
                value={gestor}
                onChange={(e) => {
                  setGestor(e.target.value);
                  setPrevia(null);
                }}
              >
                {ativos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="campo">
            <span className="rotulo">A partir de</span>
            <input
              type="date"
              className="input"
              value={desde}
              onChange={(e) => {
                setDesde(e.target.value);
                setPrevia(null);
              }}
            />
          </label>
        </div>
        <label className="campo">
          <span className="rotulo">Linhas da planilha</span>
          <textarea
            className="textarea vis-colar"
            rows={7}
            value={texto}
            placeholder={'DATA\tDIA\tMANHÃ\tTARDE\tNOITE\n05/01/2027\tTerça\tLoja A\tLoja B'}
            onChange={(e) => {
              setTexto(e.target.value);
              setPrevia(null);
            }}
          />
        </label>
        {erro && <p className="erro-form">{erro}</p>}

        {previa && (
          <div className="vis-previa">
            <p>
              <strong className="num">{previa.novas.length}</strong> visita{previa.novas.length === 1 ? '' : 's'} nova{previa.novas.length === 1 ? '' : 's'} para{' '}
              {primeiroNome(nomeGestor)}
              {previa.repetidas > 0 && ` · ${previa.repetidas} já estavam no to-do`}
              {previa.passadas > 0 && ` · ${previa.passadas} antes de ${dataCurta(desde)} ficaram de fora`}
            </p>
            {previa.clientesNovos.length > 0 && (
              <p className="campo-ajuda">
                Clientes que vão ser criados: {previa.clientesNovos.join(', ')}. Se algum já existe com outro nome, corrija na planilha antes.
              </p>
            )}
            {previa.novas.length > 0 && (
              <ul className="vis-previa-lista">
                {previa.novas.slice(0, 8).map((n, i) => (
                  <li key={i}>
                    <span className="num">{dataCurta(n.day)}</span> {NOME_TURNO[n.shift]} · <strong>{n.cliente}</strong>
                    {n.notes && <small> · {n.notes}</small>}
                  </li>
                ))}
                {previa.novas.length > 8 && <li className="campo-ajuda">e mais {previa.novas.length - 8}</li>}
              </ul>
            )}
          </div>
        )}

        <div className="form-acoes">
          <button type="button" className="btn btn-quieto" onClick={aoFechar}>
            Cancelar
          </button>
          {previa && previa.novas.length > 0 ? (
            <button type="button" className="btn btn-acao" disabled={ocupado} onClick={() => void enviar(false)}>
              Importar {previa.novas.length} visita{previa.novas.length === 1 ? '' : 's'}
            </button>
          ) : (
            <button type="button" className="btn btn-acao" disabled={ocupado || !texto.trim()} onClick={() => void enviar(true)}>
              Ver prévia
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
