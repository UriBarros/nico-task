// Aba Clientes: o financeiro de cada cliente, vindo do Nico (a plataforma de lojas).
// Estrutura dominante: extrato por cliente. Cada linha é um cliente, com o faturamento em destaque e
// líquido, repasse e cancelados ao lado. Por quê: o gestor abre no celular, na loja, para saber quanto
// vendeu e quanto vai cair; em lista isso cabe a 360px sem rolagem lateral, o que uma tabela não faz.
// O Diretor (e o Desenvolvedor) vê todos e marca os gestores de cada um; o gestor vê só os dele.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Pencil, Store } from 'lucide-react';
import type { Cliente } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { useCarregar } from '../lib/useCarregar';
import { guardarCliente, useEstado } from '../lib/store';
import { toast } from '../lib/toast';
import { dataCurta } from '../lib/datas';
import { navegar } from '../lib/router';
import { Carregando, Modal, Vazio } from '../components/Kit';

type Periodo = 'mes' | 'mes-anterior' | '7d';
const PERIODOS: { id: Periodo; nome: string }[] = [
  { id: 'mes', nome: 'Mês atual' },
  { id: 'mes-anterior', nome: 'Mês anterior' },
  { id: '7d', nome: 'Últimos 7 dias' },
];

interface Numeros {
  faturamento: number | null;
  pedidos: number | null;
  ticketMedio: number | null;
  liquido: number | null;
  proximoRepasse: { data: string; valor: number | null } | null;
  cancelados: number | null;
  valorCancelado: number | null;
  taxaCancelamento: number | null;
  semFinancas: boolean;
  avisos: string[];
}

interface LinhaCliente extends Cliente {
  numeros?: Numeros;
  erro?: string;
}

interface Painel {
  periodo: { chave: Periodo; de: string; ate: string };
  nico: { configurado: boolean };
  clientes: LinhaCliente[];
}

interface Restaurante {
  id: string;
  nome: string;
  lojas: { nome: string; plataforma: string | null }[];
}

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const inteiro = new Intl.NumberFormat('pt-BR');
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const dinheiro = (v: number | null | undefined) => (v == null ? '—' : reais.format(v));

const chave = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function ClientesView() {
  const { eu, pessoas } = useEstado();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const { dados, erro, recarregar } = useCarregar(() => api.get<Painel>(`/api/clientes/financeiro?periodo=${periodo}`));
  const [editando, setEditando] = useState<LinhaCliente | null>(null);
  const diretor = eu?.role === 'ceo';

  // A primeira busca é a do useCarregar; depois, busca de novo só quando o período muda
  const buscado = useRef(periodo);
  useEffect(() => {
    if (buscado.current === periodo) return;
    buscado.current = periodo;
    void recarregar();
  }, [periodo, recarregar]);

  const linhas = useMemo(() => {
    const l = [...(dados?.clientes ?? [])];
    return l.sort((a, b) => (b.numeros?.faturamento ?? -1) - (a.numeros?.faturamento ?? -1) || a.name.localeCompare(b.name, 'pt-BR'));
  }, [dados]);

  const total = useMemo(() => {
    const com = linhas.filter((c) => c.numeros?.faturamento != null);
    return {
      clientes: com.length,
      faturamento: com.reduce((s, c) => s + (c.numeros?.faturamento ?? 0), 0),
      pedidos: com.reduce((s, c) => s + (c.numeros?.pedidos ?? 0), 0),
    };
  }, [linhas]);

  const nomeGestores = (ids: string[]) =>
    ids
      .map((id) => pessoas.find((p) => p.id === id)?.name)
      .filter(Boolean)
      .join(', ');

  if (!eu) return null;

  return (
    <div className="clientes-view">
      <div className="atividade-barra">
        <div className="segmentado" role="group" aria-label="Período">
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" className={`segmento ${periodo === p.id ? 'on' : ''}`} aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>
              {p.nome}
            </button>
          ))}
        </div>
      </div>

      {erro && <p className="erro-form">{erro}</p>}
      {!dados && !erro ? (
        <Carregando />
      ) : dados && linhas.length === 0 ? (
        <Vazio
          icone={<Store size={22} />}
          titulo={diretor ? 'Nenhum cliente ainda' : 'Nenhum cliente seu ainda'}
          texto={
            diretor
              ? 'Os clientes aparecem aqui quando entram numa tarefa ou numa visita.'
              : 'O Diretor marca quais clientes você cuida. Quando marcar, eles aparecem aqui com os números do Nico.'
          }
        />
      ) : dados ? (
        <section className="painel">
          <header className="painel-cabeca">
            <h2>
              {diretor ? 'Todos os clientes' : 'Seus clientes'} <span className="secao-num">{linhas.length}</span>
            </h2>
            {total.clientes > 0 && (
              <span>
                {reais.format(total.faturamento)} · {inteiro.format(total.pedidos)} pedidos
              </span>
            )}
          </header>

          {!dados.nico.configurado && (
            <p className="extrato-aviso">
              {diretor ? (
                <>
                  Os números ainda não aparecem: ligue o Nico em{' '}
                  <button type="button" className="link" onClick={() => navegar('/ajustes')}>
                    Ajustes
                  </button>
                  .
                </>
              ) : (
                'Os números do Nico ainda não foram ligados pelo Diretor.'
              )}
            </p>
          )}

          <ul className="extrato">
            {linhas.map((c) => (
              <LinhaExtrato
                key={c.id}
                c={c}
                gestores={nomeGestores(c.gestores)}
                diretor={diretor}
                nicoLigado={dados.nico.configurado}
                aoEditar={() => setEditando(c)}
              />
            ))}
          </ul>
          <p className="campo-ajuda">Faturamento e pedidos somam iFood e 99Food. Líquido e repasse são só do iFood, nas lojas com o app de Finanças liberado.</p>
        </section>
      ) : null}

      {editando && (
        <EditarCliente
          c={editando}
          nicoLigado={Boolean(dados?.nico.configurado)}
          aoFechar={() => setEditando(null)}
          aoSalvar={(novo) => {
            guardarCliente(novo);
            setEditando(null);
            void recarregar();
          }}
        />
      )}
    </div>
  );
}

function LinhaExtrato({
  c,
  gestores,
  diretor,
  nicoLigado,
  aoEditar,
}: {
  c: LinhaCliente;
  gestores: string;
  diretor: boolean;
  nicoLigado: boolean;
  aoEditar: () => void;
}) {
  const n = c.numeros;
  return (
    <li className={`extrato-linha ${diretor ? 'com-acao' : ''}`}>
      <div className="extrato-quem">
        <strong>{c.name}</strong>
        {diretor && <small>{gestores || 'Sem gestor'}</small>}
      </div>

      {!c.nico ? (
        <p className="extrato-sem">{diretor ? 'Não ligado ao Nico' : 'Sem números do Nico'}</p>
      ) : !nicoLigado ? (
        <p className="extrato-sem">—</p>
      ) : c.erro ? (
        <p className="extrato-sem extrato-erro">{c.erro}</p>
      ) : n ? (
        <>
          <div className="extrato-valor">
            <strong>{dinheiro(n.faturamento)}</strong>
            <small>
              {n.pedidos == null ? 'pedidos —' : `${inteiro.format(n.pedidos)} pedidos`}
              {n.ticketMedio != null && ` · ticket ${reais.format(n.ticketMedio)}`}
            </small>
          </div>
          <dl className="extrato-numeros">
            <div>
              <dt>Líquido</dt>
              <dd>{n.semFinancas ? <span className="texto-suave">sem Finanças</span> : dinheiro(n.liquido)}</dd>
            </div>
            <div>
              <dt>Próximo repasse</dt>
              <dd>
                {n.proximoRepasse ? (
                  <>
                    {dinheiro(n.proximoRepasse.valor)} <small>{dataCurta(n.proximoRepasse.data.slice(0, 10))}</small>
                  </>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt>Cancelados</dt>
              <dd>
                {n.cancelados == null ? (
                  '—'
                ) : (
                  <>
                    {inteiro.format(n.cancelados)}
                    {n.taxaCancelamento != null && <small>{pct.format(n.taxaCancelamento)}</small>}
                  </>
                )}
              </dd>
            </div>
          </dl>
          {n.avisos.length > 0 && <p className="extrato-sem extrato-erro extrato-avisos">{n.avisos.join(' · ')}</p>}
        </>
      ) : null}

      {diretor && (
        <button type="button" className="icone-btn extrato-editar" onClick={aoEditar} aria-label={`Editar ${c.name}`}>
          <Pencil size={16} />
        </button>
      )}
    </li>
  );
}

function EditarCliente({
  c,
  nicoLigado,
  aoFechar,
  aoSalvar,
}: {
  c: LinhaCliente;
  nicoLigado: boolean;
  aoFechar: () => void;
  aoSalvar: (c: Cliente) => void;
}) {
  const { pessoas } = useEstado();
  const gestores = pessoas.filter((p) => p.role === 'gestor' && p.active);
  const [marcados, setMarcados] = useState<string[]>(c.gestores);
  const { dados: rest, erro: erroRest } = useCarregar(() =>
    nicoLigado ? api.get<{ restaurantes: Restaurante[] }>('/api/nico-plataforma/restaurantes') : Promise.resolve({ restaurantes: [] }),
  );
  const sugerido = useMemo(() => {
    if (c.nico || !rest) return null;
    const alvo = chave(c.name);
    return rest.restaurantes.find((r) => chave(r.nome) === alvo) ?? null;
  }, [c, rest]);
  const [restaurante, setRestaurante] = useState<string | null>(null);
  const escolhido = restaurante ?? c.nico?.id ?? sugerido?.id ?? '';
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const alternar = (id: string) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      let r = await api.put<{ cliente: Cliente }>(`/api/clientes/${c.id}/gestores`, { gestores: marcados });
      if (nicoLigado && escolhido !== (c.nico?.id ?? '')) {
        r = await api.put<{ cliente: Cliente }>(`/api/clientes/${c.id}/nico`, { restaurante_id: escolhido || null });
      }
      toast.ok('Cliente salvo');
      aoSalvar(r.cliente);
    } catch (e2) {
      setErro(mensagemDeErro(e2));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal titulo={c.name} aoFechar={aoFechar}>
      <form className="form" onSubmit={(e) => void salvar(e)}>
        <fieldset className="campo cli-gestores">
          <legend className="rotulo">Gestores deste cliente</legend>
          {gestores.length ? (
            gestores.map((p) => (
              <label key={p.id} className="vis-proximas">
                <input type="checkbox" checked={marcados.includes(p.id)} onChange={() => alternar(p.id)} />
                <span>{p.name}</span>
              </label>
            ))
          ) : (
            <p className="campo-ajuda">Nenhum gestor ativo em Equipe.</p>
          )}
          <p className="campo-ajuda">Cada gestor vê na aba Clientes só os clientes marcados para ele.</p>
        </fieldset>

        <label className="campo">
          <span className="rotulo">Restaurante no Nico</span>
          {!nicoLigado ? (
            <span className="campo-ajuda">Ligue o Nico em Ajustes para escolher.</span>
          ) : erroRest ? (
            <span className="erro-form">{erroRest}</span>
          ) : !rest ? (
            <span className="campo-ajuda">Carregando restaurantes…</span>
          ) : (
            <>
              <select className="select" value={escolhido} onChange={(e) => setRestaurante(e.target.value)}>
                <option value="">Nenhum</option>
                {c.nico && !rest.restaurantes.some((r) => r.id === c.nico?.id) && <option value={c.nico.id}>{c.nico.nome} (não está mais no Nico)</option>}
                {rest.restaurantes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                    {r.lojas.length ? ` · ${r.lojas.length} ${r.lojas.length === 1 ? 'loja' : 'lojas'}` : ''}
                  </option>
                ))}
              </select>
              {sugerido && escolhido === sugerido.id && restaurante === null && <span className="campo-ajuda">Sugerido pelo nome. Confira antes de salvar.</span>}
            </>
          )}
        </label>

        {erro && (
          <p className="erro-form" role="alert">
            {erro}
          </p>
        )}
        <div className="form-acoes">
          <button type="button" className="btn btn-quieto" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-acao" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
