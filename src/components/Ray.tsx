import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { MessageCircle, SendHorizontal, Trash2, X } from 'lucide-react';
import { api, mensagemDeErro } from '../lib/api';
import { carregarTudo, useEstado } from '../lib/store';
import { abrirTarefa } from '../lib/ui';
import { navegar } from '../lib/router';
import { primeiroNome } from '../lib/rotulos';
import { quandoFoi } from '../lib/datas';
import { toast } from '../lib/toast';
import { Carregando } from './Kit';

// Ray: a assistente com IA. Fica num botão no canto inferior direito de todas as telas;
// o clique abre o chat. A mesma Ray atende no WhatsApp (a conversa é uma só).

/** O rosto da Ray: dois olhos (que piscam de vez em quando) e um sorriso. Usa a cor do texto. */
export function RostoRay({ tamanho = 24 }: { tamanho?: number }) {
  return (
    <svg className="rosto-ray" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <g className="rosto-ray-olhos" fill="currentColor">
        <rect x="7" y="7.5" width="2.6" height="4.4" rx="1.3" />
        <rect x="14.4" y="7.5" width="2.6" height="4.4" rx="1.3" />
      </g>
      <path d="M7.4 14.6c1.2 1.6 2.8 2.4 4.6 2.4s3.4-.8 4.6-2.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

interface Mensagem {
  id: string;
  papel: 'pessoa' | 'nico';
  canal: 'painel' | 'whatsapp';
  texto: string;
  created_at: string;
  pendente?: boolean;
}

const SUGESTOES_DIRETOR = ['O que tá atrasado na equipe?', 'O que eu tenho pra hoje?', 'Como foi a semana de cada gestor?'];
const SUGESTOES_GESTOR = ['O que eu tenho pra hoje?', 'Tem algo atrasado comigo?', 'O que tá esperando o cliente?'];

/** Bom dia / boa tarde / boa noite pela hora de quem está usando. */
function saudacao() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** *negrito* do jeito do WhatsApp e #12 vira link para a tarefa. */
function Texto({ texto, abrir }: { texto: string; abrir: (seq: number) => void }) {
  const partes: ReactNode[] = [];
  const re = /\*([^*\n]+)\*|#(\d{1,6})\b/g;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    if (m[1] !== undefined) {
      partes.push(<strong key={k++}>{<Texto texto={m[1]} abrir={abrir} />}</strong>);
    } else {
      const seq = Number(m[2]);
      partes.push(
        <button key={k++} type="button" className="ray-codigo" onClick={() => abrir(seq)}>
          #{seq}
        </button>,
      );
    }
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return <>{partes}</>;
}

export function Ray() {
  const [aberto, setAberto] = useState(false);
  const botaoRef = useRef<HTMLButtonElement>(null);

  const fechar = () => {
    setAberto(false);
    botaoRef.current?.focus();
  };

  return (
    <>
      {aberto && <PainelRay aoFechar={fechar} />}
      <button
        ref={botaoRef}
        type="button"
        className={`ray-botao ${aberto ? 'aberto' : ''}`}
        onClick={() => (aberto ? fechar() : setAberto(true))}
        aria-label={aberto ? 'Fechar o chat da Ray' : 'Abrir o chat da Ray (assistente)'}
        aria-expanded={aberto}
        title="Ray, sua assistente"
      >
        {aberto ? <X size={22} /> : <RostoRay tamanho={30} />}
      </button>
    </>
  );
}

function PainelRay({ aoFechar }: { aoFechar: () => void }) {
  const { eu, tarefas } = useEstado();
  const [mensagens, setMensagens] = useState<Mensagem[] | null>(null);
  const [configurado, setConfigurado] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let vivo = true;
    api
      .get<{ nico: { configurado: boolean }; mensagens: Mensagem[] }>('/api/nico')
      .then((r) => {
        if (!vivo) return;
        setMensagens(r.mensagens);
        setConfigurado(r.nico.configurado);
      })
      .catch((e) => vivo && setErro(mensagemDeErro(e)));
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: 'end' });
  }, [mensagens, pensando]);

  // Esc fecha o chat (se a gaveta de uma tarefa estiver aberta por cima, ela fecha primeiro)
  useEffect(() => {
    const aoTeclar = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.drawer-fundo, .modal-fundo')) aoFechar();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [aoFechar]);

  const abrir = (seq: number) => {
    const t = tarefas.find((x) => x.seq === seq);
    if (t) abrirTarefa(t.id);
    else toast.info(`Não encontrei a tarefa #${seq} entre as suas.`);
  };

  const enviar = async (msg: string) => {
    const limpo = msg.trim();
    if (!limpo || pensando) return;
    const provisoria: Mensagem = { id: `p${Date.now()}`, papel: 'pessoa', canal: 'painel', texto: limpo, created_at: new Date().toISOString(), pendente: true };
    setMensagens((l) => [...(l ?? []), provisoria]);
    setTexto('');
    setPensando(true);
    try {
      const r = await api.post<{ mensagens: Mensagem[]; mudou: boolean }>('/api/nico', { mensagem: limpo });
      setMensagens((l) => [...(l ?? []).filter((x) => x.id !== provisoria.id), ...r.mensagens]);
      if (r.mudou) void carregarTudo({ silencioso: true });
    } catch (e) {
      setMensagens((l) => (l ?? []).filter((x) => x.id !== provisoria.id));
      setTexto(limpo);
      toast.erro(mensagemDeErro(e));
    } finally {
      setPensando(false);
      campoRef.current?.focus();
    }
  };

  const aoEnviar = (e: FormEvent) => {
    e.preventDefault();
    void enviar(texto);
  };

  const aoTeclarCampo = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void enviar(texto);
    }
  };

  const limpar = async () => {
    try {
      await api.delete('/api/nico');
      setMensagens([]);
      toast.ok('Conversa apagada');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    }
  };

  const corpo = () => {
    if (erro) return <p className="erro-form">{erro}</p>;
    if (!mensagens || !eu) return <Carregando linhas={4} />;
    if (!configurado) {
      return (
        <div className="ray-boas-vindas">
          <p>
            <strong>A Ray ainda não está ligada.</strong>
          </p>
          <p>
            {eu.role === 'ceo'
              ? 'Coloque a chave da Anthropic em Ajustes → Ray para ela começar a responder aqui e no WhatsApp.'
              : 'Peça ao Diretor para ligar a Ray em Ajustes.'}
          </p>
          {eu.role === 'ceo' && (
            <button
              type="button"
              className="btn btn-acao btn-p"
              onClick={() => {
                navegar('/ajustes');
                aoFechar();
              }}
            >
              Ir para Ajustes
            </button>
          )}
        </div>
      );
    }
    const sugestoes = eu.role === 'ceo' ? SUGESTOES_DIRETOR : SUGESTOES_GESTOR;
    return (
      <>
        {mensagens.length === 0 && !pensando && (
          <div className="ray-boas-vindas">
            <span className="ray-boas-vindas-avatar" aria-hidden="true">
              <RostoRay tamanho={34} />
            </span>
            <p>
              <strong>
                {saudacao()}, {primeiroNome(eu.name)}! 👋
              </strong>
              <br />
              Eu sou a Ray. Me conta o que precisa que eu crio, acompanho e atualizo as tarefas pra você. Pode escrever do seu jeito, igual no
              WhatsApp.
            </p>
            <div className="ray-sugestoes">
              {sugestoes.map((s) => (
                <button key={s} type="button" className="btn btn-p" onClick={() => void enviar(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {mensagens.map((m) => (
          <div key={m.id} className={`ray-msg ${m.papel === 'nico' ? 'dele' : 'minha'} ${m.pendente ? 'pendente' : ''}`}>
            <div className="ray-balao">
              <Texto texto={m.texto} abrir={abrir} />
            </div>
            <small>
              {m.canal === 'whatsapp' && (
                <>
                  <MessageCircle size={11} aria-hidden="true" /> WhatsApp ·{' '}
                </>
              )}
              {m.pendente ? 'enviando…' : quandoFoi(m.created_at)}
            </small>
          </div>
        ))}
        {pensando && (
          <div className="ray-msg dele">
            <div className="ray-balao ray-pensando" aria-label="A Ray está digitando">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
      </>
    );
  };

  const podeEscrever = Boolean(mensagens && configurado && !erro);

  return (
    <section className="ray-painel" role="dialog" aria-label="Chat com a Ray">
      <header className="ray-cabeca">
        <span className="ray-avatar" aria-hidden="true">
          <RostoRay tamanho={22} />
          <i className="ray-online" />
        </span>
        <div className="ray-titulo">
          <strong>Ray</strong>
          <small>{pensando ? 'digitando…' : 'Sua parceira nas tarefas'}</small>
        </div>
        {mensagens && mensagens.length > 0 && (
          <button type="button" className="icone-btn" onClick={() => void limpar()} disabled={pensando} aria-label="Apagar conversa" title="Apagar conversa">
            <Trash2 size={16} />
          </button>
        )}
        <button type="button" className="icone-btn" onClick={aoFechar} aria-label="Fechar chat" title="Fechar">
          <X size={18} />
        </button>
      </header>

      <div className="ray-conversa" aria-live="polite">
        {corpo()}
        <div ref={fimRef} />
      </div>

      {podeEscrever && (
        <form className="ray-envio" onSubmit={aoEnviar}>
          <textarea
            ref={campoRef}
            className="textarea"
            rows={1}
            maxLength={4000}
            placeholder="Escreva para a Ray…"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={aoTeclarCampo}
            aria-label="Mensagem para a Ray"
            autoFocus
          />
          <button type="submit" className="btn btn-acao" disabled={pensando || !texto.trim()} aria-label="Enviar">
            <SendHorizontal size={16} />
          </button>
        </form>
      )}
    </section>
  );
}
