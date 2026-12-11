import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Bot, MessageCircle, SendHorizontal, Trash2 } from 'lucide-react';
import { api, mensagemDeErro } from '../lib/api';
import { carregarTudo, useEstado } from '../lib/store';
import { abrirTarefa } from '../lib/ui';
import { navegar } from '../lib/router';
import { primeiroNome } from '../lib/rotulos';
import { quandoFoi } from '../lib/datas';
import { toast } from '../lib/toast';
import { Carregando, Vazio } from '../components/Kit';

interface Mensagem {
  id: string;
  papel: 'pessoa' | 'nico';
  canal: 'painel' | 'whatsapp';
  texto: string;
  created_at: string;
  pendente?: boolean;
}

const SUGESTOES_DIRETOR = ['O que está atrasado na equipe?', 'O que eu tenho para hoje?', 'Como está a semana de cada gestor?'];
const SUGESTOES_GESTOR = ['O que eu tenho para hoje?', 'O que está atrasado?', 'O que está aguardando cliente?'];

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
        <button key={k++} type="button" className="nico-codigo" onClick={() => abrir(seq)}>
          #{seq}
        </button>,
      );
    }
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return <>{partes}</>;
}

export function NicoView() {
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

  const aoTeclar = (e: KeyboardEvent<HTMLTextAreaElement>) => {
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

  if (erro) return <p className="erro-form">{erro}</p>;
  if (!mensagens || !eu) return <Carregando />;

  if (!configurado) {
    return (
      <Vazio
        icone={<Bot size={22} />}
        titulo="O Nico ainda não está ligado"
        texto={
          eu.role === 'ceo'
            ? 'Coloque a chave da Anthropic em Ajustes → Nico para ele começar a responder aqui e no WhatsApp.'
            : 'Peça ao Diretor para ligar o Nico em Ajustes.'
        }
      >
        {eu.role === 'ceo' && (
          <button type="button" className="btn btn-acao" onClick={() => navegar('/ajustes')}>
            Ir para Ajustes
          </button>
        )}
      </Vazio>
    );
  }

  const sugestoes = eu.role === 'ceo' ? SUGESTOES_DIRETOR : SUGESTOES_GESTOR;

  return (
    <section className="nico painel">
      <header className="painel-cabeca">
        <h2>
          <Bot size={18} /> Nico
        </h2>
        {mensagens.length > 0 && (
          <button type="button" className="btn btn-p btn-quieto" onClick={() => void limpar()} disabled={pensando}>
            <Trash2 size={14} /> Apagar conversa
          </button>
        )}
      </header>

      <div className="nico-conversa" aria-live="polite">
        {mensagens.length === 0 && !pensando && (
          <div className="nico-boas-vindas">
            <p>
              Oi, {primeiroNome(eu.name)}! Eu vejo, crio e atualizo tarefas por você. Pode escrever do seu jeito, como no WhatsApp.
            </p>
            <div className="nico-sugestoes">
              {sugestoes.map((s) => (
                <button key={s} type="button" className="btn btn-p" onClick={() => void enviar(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {mensagens.map((m) => (
          <div key={m.id} className={`nico-msg ${m.papel === 'nico' ? 'dele' : 'minha'} ${m.pendente ? 'pendente' : ''}`}>
            <div className="nico-balao">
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
          <div className="nico-msg dele">
            <div className="nico-balao nico-pensando" aria-label="O Nico está pensando">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
        <div ref={fimRef} />
      </div>

      <form className="nico-envio" onSubmit={aoEnviar}>
        <textarea
          ref={campoRef}
          className="textarea"
          rows={2}
          maxLength={4000}
          placeholder="Ex.: cria pra Ana ligar para o fornecedor até sexta"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={aoTeclar}
          aria-label="Mensagem para o Nico"
          autoFocus
        />
        <button type="submit" className="btn btn-acao" disabled={pensando || !texto.trim()} aria-label="Enviar">
          <SendHorizontal size={16} />
        </button>
      </form>
    </section>
  );
}
