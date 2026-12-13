import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, Flag, Hourglass, Store, X } from 'lucide-react';
import type { Prioridade, Tarefa } from '../types';
import { PRIORIDADES, PRIORITY_LABELS, iniciais } from '../lib/rotulos';
import { diaDaSemana, hoje, rotuloData, somarDias } from '../lib/datas';
import { clientePorNome, useEstado } from '../lib/store';

// ─── Avatar ─────────────────────────────────────────────────────────────────
export function corDe(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 5;
}

/** Foto de perfil quando a pessoa tem; se não tiver (ou não carregar), as iniciais. */
export function Avatar({ id, nome, tamanho = 'p' }: { id: string; nome: string; tamanho?: 'p' | 'm' | 'g' | 'xl' }) {
  const { pessoas } = useEstado();
  const foto = pessoas.find((p) => p.id === id)?.foto ?? null;
  const [falhou, setFalhou] = useState<string | null>(null);
  const comFoto = Boolean(foto) && falhou !== foto;
  return (
    <span className={`avatar av-${corDe(id)} avatar-${tamanho}${comFoto ? ' avatar-com-foto' : ''}`} title={nome} aria-label={nome}>
      {comFoto ? (
        <img src={`/api/pessoas/${encodeURIComponent(id)}/foto?v=${foto}`} alt="" width={96} height={96} decoding="async" onError={() => setFalhou(foto)} />
      ) : (
        iniciais(nome)
      )}
    </span>
  );
}

// ─── Instrumentos ───────────────────────────────────────────────────────────
// Números de apoio sem caixa e sem ícone: rótulo, número e um detalhe. Em linha (Reunião)
// ou em coluna, como extrato (Dashboard). O número que manda na tela não entra aqui.
export type Instrumento = { rotulo: string; valor: number | string; detalhe?: string; alerta?: boolean };

export function Instrumentos({ itens, rotulo, coluna = false }: { itens: Instrumento[]; rotulo: string; coluna?: boolean }) {
  return (
    <dl className={`instrumentos${coluna ? ' instrumentos-coluna' : ''}`} aria-label={rotulo}>
      {itens.map((i) => (
        <div key={i.rotulo} className={`instrumento${i.alerta ? ' instrumento-alerta' : ''}`}>
          <dt>{i.rotulo}</dt>
          <dd>
            <strong className="num">{i.valor}</strong>
            {i.detalhe && <small>{i.detalhe}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ─── Chips ──────────────────────────────────────────────────────────────────
export function ChipPrioridade({ p, sempre = false }: { p: Prioridade; sempre?: boolean }) {
  if (p === 'none' && !sempre) return null;
  return (
    <span className={`chip chip-prio prio-${p}`}>
      <Flag size={12} aria-hidden="true" />
      {PRIORITY_LABELS[p]}
    </span>
  );
}

export function ChipData({ t }: { t: Pick<Tarefa, 'due_date' | 'status'> }) {
  if (!t.due_date) return null;
  const base = hoje();
  const classe =
    t.status === 'done' || t.status === 'waiting' ? '' : t.due_date < base ? 'chip-atrasada' : t.due_date === base ? 'chip-hoje' : '';
  return (
    <span className={`chip chip-data ${classe}`}>
      <CalendarDays size={12} aria-hidden="true" />
      {rotuloData(t.due_date)}
    </span>
  );
}

// ─── Popover (posição fixa, não é cortado por áreas com rolagem) ────────────
export function Popover({
  gatilho,
  children,
  largura = 240,
}: {
  gatilho: (p: { aberto: boolean; alternar: () => void; ref: RefObject<HTMLButtonElement | null> }) => ReactNode;
  children: (fechar: () => void) => ReactNode;
  largura?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLButtonElement | null>(null);
  const painel = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!aberto || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const altura = painel.current?.offsetHeight ?? 280;
    const cabeEmbaixo = r.bottom + 6 + altura < window.innerHeight;
    setPos({
      top: cabeEmbaixo ? r.bottom + 6 : Math.max(8, r.top - altura - 6),
      left: Math.min(Math.max(8, r.left), window.innerWidth - largura - 8),
    });
  }, [aberto, largura]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!painel.current?.contains(alvo) && !ref.current?.contains(alvo)) setAberto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAberto(false);
      }
    };
    const rolar = () => setAberto(false);
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('resize', rolar);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('resize', rolar);
    };
  }, [aberto]);

  return (
    <>
      {gatilho({ aberto, alternar: () => setAberto((v) => !v), ref })}
      {aberto &&
        createPortal(
          <div
            ref={painel}
            className="popover"
            role="dialog"
            style={{ width: largura, top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
          >
            {children(() => setAberto(false))}
          </div>,
          document.body,
        )}
    </>
  );
}

export function PopoverPrioridade({ valor, aoEscolher }: { valor: Prioridade; aoEscolher: (p: Prioridade) => void }) {
  return (
    <Popover
      largura={200}
      gatilho={({ alternar, ref, aberto }) => (
        <button ref={ref} type="button" className="campo-botao" onClick={alternar} aria-expanded={aberto}>
          <span className={`priority-dot prio-${valor}`} />
          {PRIORITY_LABELS[valor]}
        </button>
      )}
    >
      {(fechar) => (
        <div className="menu-lista" role="listbox" aria-label="Prioridade">
          {PRIORIDADES.map((p) => (
            <button
              key={p}
              type="button"
              role="option"
              aria-selected={p === valor}
              className="menu-item"
              onClick={() => {
                aoEscolher(p);
                fechar();
              }}
            >
              <span className={`priority-dot prio-${p}`} />
              <span className="menu-item-texto">{PRIORITY_LABELS[p]}</span>
              {p === valor && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

export function PopoverData({
  valor,
  aoEscolher,
  rotuloVazio = 'Sem data',
}: {
  valor: string | null;
  aoEscolher: (d: string | null) => void;
  rotuloVazio?: string;
}) {
  const base = hoje();
  const diasAteSegunda = ((8 - diaDaSemana(base)) % 7) || 7;
  const atalhos: [string, string | null][] = [
    ['Hoje', base],
    ['Amanhã', somarDias(base, 1)],
    ['Próxima segunda', somarDias(base, diasAteSegunda)],
    ['Daqui a 1 semana', somarDias(base, 7)],
    ['Sem data', null],
  ];
  const atrasada = valor && valor < base;
  return (
    <Popover
      largura={230}
      gatilho={({ alternar, ref, aberto }) => (
        <button ref={ref} type="button" className={`campo-botao ${atrasada ? 'texto-atrasada' : ''}`} onClick={alternar} aria-expanded={aberto}>
          <CalendarDays size={14} />
          {valor ? rotuloData(valor) : rotuloVazio}
        </button>
      )}
    >
      {(fechar) => (
        <div className="menu-lista">
          {atalhos.map(([rotulo, d]) => (
            <button
              key={rotulo}
              type="button"
              className="menu-item"
              onClick={() => {
                aoEscolher(d);
                fechar();
              }}
            >
              <span className="menu-item-texto">{rotulo}</span>
              {d && <span className="menu-item-dica">{rotuloData(d)}</span>}
            </button>
          ))}
          <label className="menu-data">
            <span>Escolher dia</span>
            <input
              type="date"
              className="input input-p"
              value={valor ?? ''}
              onChange={(e) => {
                aoEscolher(e.target.value || null);
                fechar();
              }}
            />
          </label>
        </div>
      )}
    </Popover>
  );
}

// ─── Modal ──────────────────────────────────────────────────────────────────
export function Modal({
  titulo,
  aoFechar,
  children,
  largura = 480,
}: {
  titulo: string;
  aoFechar: () => void;
  children: ReactNode;
  largura?: number;
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFechar();
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [aoFechar]);
  return createPortal(
    <div className="modal-fundo" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: largura }}>
        <div className="modal-cabeca">
          <h2>{titulo}</h2>
          <button type="button" className="icone-btn" onClick={aoFechar} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ─── Interruptor ────────────────────────────────────────────────────────────
export function Interruptor({
  ligado,
  aoMudar,
  rotulo,
  dica,
}: {
  ligado: boolean;
  aoMudar: (v: boolean) => void;
  rotulo: string;
  dica?: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={ligado} className="interruptor-linha" onClick={() => aoMudar(!ligado)}>
      <span className={`interruptor ${ligado ? 'on' : ''}`} aria-hidden="true">
        <span />
      </span>
      <span className="interruptor-texto">
        <strong>{rotulo}</strong>
        {dica && <small>{dica}</small>}
      </span>
    </button>
  );
}

// ─── Estados vazios e carga ─────────────────────────────────────────────────
export function Vazio({ icone, titulo, texto, children }: { icone?: ReactNode; titulo: string; texto?: string; children?: ReactNode }) {
  return (
    <div className="vazio">
      {icone && <div className="vazio-icone">{icone}</div>}
      <strong>{titulo}</strong>
      {texto && <p>{texto}</p>}
      {children}
    </div>
  );
}

export function Carregando({ linhas = 5 }: { linhas?: number }) {
  return (
    <div className="carregando" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="esqueleto" style={{ width: `${88 - ((i * 13) % 30)}%` }} />
      ))}
    </div>
  );
}

// ─── Cliente / loja ─────────────────────────────────────────────────────────
export function ChipCliente({ nome }: { nome: string | null }) {
  if (!nome) return null;
  return (
    <span className="chip chip-cliente" title={`Cliente: ${nome}`}>
      <Store size={12} aria-hidden="true" />
      {nome}
    </span>
  );
}

/** "Aguardando cliente": a bola está com o cliente, por isso não conta como atrasada. */
export function ChipAguardando({ t }: { t: Pick<Tarefa, 'status'> }) {
  if (t.status !== 'waiting') return null;
  return (
    <span className="chip chip-aguardando" title="Aguardando o cliente: não conta como atrasada">
      <Hourglass size={12} aria-hidden="true" />
      Aguardando cliente
    </span>
  );
}

/** Sugestões de clientes ativos para um <input list=...>. */
export function ListaClientes({ id }: { id: string }) {
  const { clientes } = useEstado();
  return (
    <datalist id={id}>
      {clientes
        .filter((c) => c.active)
        .map((c) => (
          <option key={c.id} value={c.name} />
        ))}
    </datalist>
  );
}

/** Campo de cliente: escolhe da lista ou digita um nome novo (vira cliente ao sair do campo). Vazio = sem cliente. */
export function CampoCliente({ valor, aoEscolher }: { valor: string | null; aoEscolher: (id: string | null) => void }) {
  const { clientes } = useEstado();
  const atual = clientes.find((c) => c.id === valor)?.name ?? '';
  const [texto, setTexto] = useState(atual);
  const idLista = useId();
  useEffect(() => setTexto(atual), [atual]);

  const confirmar = async () => {
    const limpo = texto.trim();
    if (limpo === atual) return;
    if (!limpo) {
      aoEscolher(null);
      return;
    }
    const id = await clientePorNome(limpo);
    if (id) aoEscolher(id);
    else setTexto(atual);
  };

  return (
    <>
      <input
        className="input input-p campo-cliente"
        list={idLista}
        value={texto}
        maxLength={80}
        placeholder="Sem cliente"
        aria-label="Cliente / loja"
        onChange={(e) => setTexto(e.target.value)}
        onBlur={() => void confirmar()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
      <ListaClientes id={idLista} />
    </>
  );
}
