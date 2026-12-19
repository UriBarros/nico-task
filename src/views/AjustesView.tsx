import { useState, type FormEvent } from 'react';
import { Copy, Eye, EyeOff, KeyRound, MessageCircle, Pencil, RefreshCw, Send, Store, Trash2, Unplug, Users } from 'lucide-react';
import type { Lembretes, TokenApi } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { useCarregar } from '../lib/useCarregar';
import { toast } from '../lib/toast';
import { quandoFoi } from '../lib/datas';
import { Carregando, Interruptor, Modal } from '../components/Kit';
import { Logo } from '../components/Logo';

type IdProvedor = 'evolution_go' | 'uazapi' | 'evolution';

interface Provedor {
  id: IdProvedor;
  nome: string;
  precisaInstancia: boolean;
  rotuloToken: string;
  exemploUrl: string;
  ondePegar: string;
}

interface ConexaoWhatsApp {
  configurado: boolean;
  provedor: IdProvedor | null;
  provedorNome: string | null;
  url: string;
  instancia: string;
  tokenMascarado: string;
  origem: 'painel' | 'env' | null;
  tokenIlegivel: boolean;
  verificacao: { ok: boolean; conectado: boolean; numero?: string | null; nome?: string | null; mensagem: string; em: string } | null;
  provedores: Provedor[];
  modoTeste: boolean;
}

interface ConfigNico {
  configurado: boolean;
  origem: 'painel' | 'env' | null;
  chaveMascarada: string;
  chaveIlegivel: boolean;
  modelo: string;
  webhook: string;
}

interface ConfigPlataformaNico {
  configurado: boolean;
  origem: 'painel' | 'env' | null;
  url: string;
  chaveMascarada: string;
  chaveIlegivel: boolean;
  conta: string | null;
  escoposFaltando: string[];
  verificado_em: string | null;
}

interface DadosAjustes {
  whatsapp: ConexaoWhatsApp;
  nico: ConfigNico;
  plataformaNico: ConfigPlataformaNico;
  lembretes: Lembretes;
  tokens: TokenApi[];
  fuso: string;
}

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

async function copiar(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.ok('Copiado');
  } catch {
    toast.info('Selecione e copie manualmente (o navegador bloqueou a cópia).');
  }
}

export function AjustesView() {
  const { dados, erro, recarregar, setDados } = useCarregar(() => api.get<DadosAjustes>('/api/ajustes'));
  if (erro) return <p className="erro-form">{erro}</p>;
  if (!dados) return <Carregando />;

  const mudarLembretes = async (patch: Partial<Lembretes>) => {
    const antes = dados.lembretes;
    setDados({ ...dados, lembretes: { ...antes, ...patch } });
    try {
      const r = await api.patch<{ lembretes: Lembretes }>('/api/ajustes/lembretes', patch);
      setDados((d) => (d ? { ...d, lembretes: r.lembretes } : d));
    } catch (e) {
      setDados((d) => (d ? { ...d, lembretes: antes } : d));
      toast.erro(mensagemDeErro(e));
    }
  };

  return (
    <div className="ajustes">
      <WhatsApp wa={dados.whatsapp} aoMudar={(whatsapp) => setDados((d) => (d ? { ...d, whatsapp } : d))} />
      <PainelRay nico={dados.nico} aoMudar={(nico) => setDados((d) => (d ? { ...d, nico } : d))} />
      <PainelPlataformaNico p={dados.plataformaNico} aoMudar={(plataformaNico) => setDados((d) => (d ? { ...d, plataformaNico } : d))} />
      <Avisos l={dados.lembretes} aoMudar={mudarLembretes} fuso={dados.fuso} />
      <CobrancaGrupo l={dados.lembretes} aoMudar={mudarLembretes} />
      <Integracao tokens={dados.tokens} aoMudar={recarregar} />
    </div>
  );
}

const telefoneBonito = (n: string) => {
  const d = n.replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('55')) return `+55 (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12 && d.startsWith('55')) return `+55 (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
};

function SeloConexao({ wa }: { wa: ConexaoWhatsApp }) {
  if (!wa.configurado) return <span className="selo selo-alerta">Não conectado</span>;
  const v = wa.verificacao;
  if (!v) return <span className="selo">{wa.provedorNome} · não verificado</span>;
  if (v.conectado) return <span className="selo selo-ok">Conectado · {wa.provedorNome}</span>;
  return <span className="selo selo-alerta">{v.ok ? 'WhatsApp desconectado' : 'Com problema'} · {wa.provedorNome}</span>;
}

function WhatsApp({ wa, aoMudar }: { wa: ConexaoWhatsApp; aoMudar: (wa: ConexaoWhatsApp) => void }) {
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState<null | 'verificar' | 'teste' | 'remover'>(null);
  const mostrarForm = editando || !wa.configurado || wa.tokenIlegivel;

  const acao = async (tipo: 'verificar' | 'teste' | 'remover') => {
    setOcupado(tipo);
    try {
      if (tipo === 'teste') {
        await api.post('/api/ajustes/whatsapp/teste');
        toast.ok('Mensagem de teste enviada para o seu WhatsApp');
      } else if (tipo === 'verificar') {
        const r = await api.post<{ whatsapp: ConexaoWhatsApp }>('/api/ajustes/whatsapp/verificar');
        aoMudar(r.whatsapp);
        if (r.whatsapp.verificacao?.conectado) toast.ok('WhatsApp conectado');
        else toast.erro(r.whatsapp.verificacao?.mensagem || 'Não consegui confirmar a conexão.');
      } else {
        const r = await api.delete<{ whatsapp: ConexaoWhatsApp }>('/api/ajustes/whatsapp');
        aoMudar(r.whatsapp);
        toast.ok(r.whatsapp.configurado ? 'Conexão do painel removida: voltou a valer a do .env' : 'WhatsApp desconectado do to-do');
      }
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  };

  const v = wa.verificacao;
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>
          <MessageCircle size={18} /> WhatsApp
        </h2>
        <SeloConexao wa={wa} />
      </header>
      <p className="texto-suave">
        É o número que manda os avisos de tarefa e os resumos do dia. Conecte pela Evolution Go, UAZAPI ou Evolution API. O token fica
        guardado cifrado no servidor e nunca volta para o navegador.
      </p>

      {mostrarForm ? (
        <FormConexao wa={wa} aoSalvar={(n) => { aoMudar(n); setEditando(false); }} aoCancelar={wa.configurado && !wa.tokenIlegivel ? () => setEditando(false) : undefined} />
      ) : (
        <>
          <dl className="conexao-dados">
            <div>
              <dt>Provedor</dt>
              <dd>{wa.provedorNome}</dd>
            </div>
            <div>
              <dt>Endereço</dt>
              <dd><code>{wa.url}</code></dd>
            </div>
            {wa.instancia && (
              <div>
                <dt>Instância</dt>
                <dd>{wa.instancia}</dd>
              </div>
            )}
            <div>
              <dt>Token</dt>
              <dd><code>{wa.tokenMascarado}</code></dd>
            </div>
            <div>
              <dt>Número</dt>
              <dd>{v?.numero ? telefoneBonito(v.numero) : <span className="texto-suave">—</span>}</dd>
            </div>
          </dl>
          {v && (
            <p className={`conexao-status ${v.conectado ? 'ok' : 'alerta'}`} role="status">
              {v.conectado ? `WhatsApp conectado${v.nome ? ` (${v.nome})` : ''}.` : v.mensagem} <small>Verificado {quandoFoi(v.em)}.</small>
            </p>
          )}
          {wa.origem === 'env' && (
            <p className="campo-ajuda">Esta conexão vem do arquivo .env do servidor. Se salvar outra aqui, a daqui passa a valer.</p>
          )}
          <div className="form-acoes form-acoes-esq">
            <button type="button" className="btn" disabled={ocupado !== null} onClick={() => void acao('verificar')}>
              <RefreshCw size={16} /> {ocupado === 'verificar' ? 'Verificando…' : 'Verificar conexão'}
            </button>
            <button type="button" className="btn" disabled={ocupado !== null} onClick={() => void acao('teste')}>
              <Send size={16} /> {ocupado === 'teste' ? 'Enviando…' : 'Enviar teste para o meu WhatsApp'}
            </button>
            <button type="button" className="btn btn-quieto" disabled={ocupado !== null} onClick={() => setEditando(true)}>
              <Pencil size={16} /> Alterar
            </button>
            {wa.origem === 'painel' && (
              <button type="button" className="btn btn-quieto texto-perigo" disabled={ocupado !== null} onClick={() => void acao('remover')}>
                <Unplug size={16} /> Desconectar
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function FormConexao({ wa, aoSalvar, aoCancelar }: { wa: ConexaoWhatsApp; aoSalvar: (wa: ConexaoWhatsApp) => void; aoCancelar?: () => void }) {
  const [provedor, setProvedor] = useState<IdProvedor>(wa.provedor ?? 'evolution_go');
  const [url, setUrl] = useState(wa.url);
  const [instancia, setInstancia] = useState(wa.instancia);
  const [token, setToken] = useState('');
  const [verToken, setVerToken] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const p = wa.provedores.find((x) => x.id === provedor) ?? wa.provedores[0];
  // Token em branco mantém o salvo, mas só se for do mesmo provedor e ainda legível
  const podeManterToken = wa.origem === 'painel' && wa.provedor === provedor && !wa.tokenIlegivel && Boolean(wa.tokenMascarado);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      const r = await api.put<{ whatsapp: ConexaoWhatsApp }>('/api/ajustes/whatsapp', { provedor, url, instancia, token });
      setToken('');
      aoSalvar(r.whatsapp);
      const v = r.whatsapp.verificacao;
      if (v?.conectado) toast.ok(`${r.whatsapp.provedorNome} conectada`);
      else toast.info(`Salvo. ${v?.mensagem ?? 'Não deu para confirmar a conexão agora.'}`);
    } catch (e2) {
      setErro(mensagemDeErro(e2));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form className="form conexao-form" onSubmit={(e) => void salvar(e)}>
      {wa.tokenIlegivel && (
        <p className="erro-form">O token salvo não pode mais ser lido (a chave do servidor mudou). Digite o token de novo.</p>
      )}
      <div className="campo">
        <span className="rotulo">Provedor</span>
        <div className="segmentado" role="radiogroup" aria-label="Provedor do WhatsApp">
          {wa.provedores.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={provedor === x.id}
              className={`segmento ${provedor === x.id ? 'on' : ''}`}
              onClick={() => setProvedor(x.id)}
            >
              {x.nome}
            </button>
          ))}
        </div>
        <p className="campo-ajuda">{p.ondePegar}</p>
      </div>
      <div className={p.precisaInstancia ? 'grade-2' : undefined}>
        <label className="campo">
          <span className="rotulo">Endereço do servidor</span>
          <input
            className="input"
            type="text"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={p.exemploUrl}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
        {p.precisaInstancia && (
          <label className="campo">
            <span className="rotulo">Nome da instância</span>
            <input className="input" value={instancia} onChange={(e) => setInstancia(e.target.value)} autoComplete="off" spellCheck={false} maxLength={120} required />
          </label>
        )}
      </div>
      <label className="campo">
        <span className="rotulo">{p.rotuloToken}</span>
        <div className="senha-wrap">
          <input
            className="input"
            type={verToken ? 'text' : 'password'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={podeManterToken ? `Em branco mantém o atual (${wa.tokenMascarado})` : 'Cole o token aqui'}
            autoComplete="new-password"
            spellCheck={false}
            maxLength={512}
            required={!podeManterToken}
          />
          <button type="button" className="senha-olho" onClick={() => setVerToken((x) => !x)} aria-label={verToken ? 'Esconder token' : 'Mostrar token'}>
            {verToken ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </label>
      {erro && <p className="erro-form" role="alert">{erro}</p>}
      <div className="form-acoes form-acoes-esq">
        <button type="submit" className="btn btn-acao" disabled={salvando}>
          {salvando ? 'Conectando…' : 'Salvar e verificar'}
        </button>
        {aoCancelar && (
          <button type="button" className="btn btn-quieto" onClick={aoCancelar} disabled={salvando}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

/** Nico, a plataforma de lojas: de lá vem o financeiro da aba Clientes. */
function PainelPlataformaNico({ p, aoMudar }: { p: ConfigPlataformaNico; aoMudar: (p: ConfigPlataformaNico) => void }) {
  const [editando, setEditando] = useState(false);
  const [url, setUrl] = useState(p.url);
  const [chave, setChave] = useState('');
  const [ver, setVer] = useState(false);
  const [ocupado, setOcupado] = useState<null | 'salvar' | 'remover'>(null);
  const [erro, setErro] = useState<string | null>(null);
  const mostrarForm = editando || !p.configurado || p.chaveIlegivel;

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setErro(null);
    setOcupado('salvar');
    try {
      const r = await api.put<{ plataformaNico: ConfigPlataformaNico }>('/api/ajustes/plataforma-nico', { url, chave });
      setChave('');
      setEditando(false);
      aoMudar(r.plataformaNico);
      toast.ok('Nico ligado');
    } catch (e2) {
      setErro(mensagemDeErro(e2));
    } finally {
      setOcupado(null);
    }
  };

  const desligar = async () => {
    setOcupado('remover');
    try {
      const r = await api.delete<{ plataformaNico: ConfigPlataformaNico }>('/api/ajustes/plataforma-nico');
      aoMudar(r.plataformaNico);
      toast.ok(r.plataformaNico.configurado ? 'Chave do painel removida: voltou a valer a do .env' : 'Nico desligado');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  };

  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>
          <Store size={20} aria-hidden="true" /> Nico (financeiro das lojas)
        </h2>
        {p.configurado ? <span className="selo selo-ok">Ligado</span> : <span className="selo selo-alerta">Desligado</span>}
      </header>
      <p className="texto-suave">
        Os números da aba Clientes (faturamento, pedidos, líquido, repasse e cancelamentos) vêm do Nico. Crie uma chave em Nico › API › Minhas chaves com
        os acessos Lojas e restaurantes, Relatórios e Financeiro. A chave fica cifrada no servidor e nunca volta para o navegador.
      </p>

      {mostrarForm ? (
        <form className="form conexao-form" onSubmit={(e) => void salvar(e)}>
          {p.chaveIlegivel && <p className="erro-form">A chave salva não pode mais ser lida (a chave do servidor mudou). Cole a chave de novo.</p>}
          <label className="campo">
            <span className="rotulo">Endereço do Nico</span>
            <input className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://nico.suaempresa.com.br" required spellCheck={false} />
          </label>
          <label className="campo">
            <span className="rotulo">Chave da API do Nico</span>
            <div className="senha-wrap">
              <input
                className="input"
                type={ver ? 'text' : 'password'}
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder={p.configurado ? 'Deixe em branco para manter a atual' : 'nico_…'}
                autoComplete="new-password"
                spellCheck={false}
                maxLength={200}
                required={!p.configurado}
              />
              <button type="button" className="senha-olho" onClick={() => setVer((x) => !x)} aria-label={ver ? 'Esconder chave' : 'Mostrar chave'}>
                {ver ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          {erro && <p className="erro-form" role="alert">{erro}</p>}
          <div className="form-acoes form-acoes-esq">
            <button type="submit" className="btn btn-acao" disabled={ocupado !== null}>
              {ocupado === 'salvar' ? 'Conferindo…' : 'Salvar e conferir'}
            </button>
            {p.configurado && !p.chaveIlegivel && (
              <button type="button" className="btn btn-quieto" onClick={() => setEditando(false)} disabled={ocupado !== null}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <dl className="conexao-dados">
            <div>
              <dt>Endereço</dt>
              <dd>{p.url}</dd>
            </div>
            {p.conta && (
              <div>
                <dt>Conta</dt>
                <dd>{p.conta}</dd>
              </div>
            )}
            <div>
              <dt>Chave</dt>
              <dd><code>{p.chaveMascarada}</code></dd>
            </div>
          </dl>
          {p.escoposFaltando.length > 0 && (
            <p className="erro-form">
              A chave não tem o acesso {p.escoposFaltando.join(', ')}. Esses números ficam em branco na aba Clientes até trocar por uma chave com esse acesso.
            </p>
          )}
          {p.origem === 'env' && <p className="campo-ajuda">Esta chave vem do arquivo .env do servidor. Se salvar outra aqui, a daqui passa a valer.</p>}
          <div className="form-acoes form-acoes-esq">
            <button type="button" className="btn btn-quieto" disabled={ocupado !== null} onClick={() => setEditando(true)}>
              <Pencil size={16} /> Trocar chave
            </button>
            {p.origem === 'painel' && (
              <button type="button" className="btn btn-quieto texto-perigo" disabled={ocupado !== null} onClick={() => void desligar()}>
                <Unplug size={16} /> Desligar
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function PainelRay({ nico, aoMudar }: { nico: ConfigNico; aoMudar: (n: ConfigNico) => void }) {
  const [editando, setEditando] = useState(false);
  const [chave, setChave] = useState('');
  const [ver, setVer] = useState(false);
  const [ocupado, setOcupado] = useState<null | 'salvar' | 'remover' | 'endereco'>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarEndereco, setConfirmarEndereco] = useState(false);
  const mostrarForm = editando || !nico.configurado || nico.chaveIlegivel;
  const endereco = `${location.origin}${nico.webhook}`;

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setErro(null);
    setOcupado('salvar');
    try {
      const r = await api.put<{ nico: ConfigNico }>('/api/ajustes/nico', { chave });
      setChave('');
      setEditando(false);
      aoMudar(r.nico);
      toast.ok('Ray ligada');
    } catch (e2) {
      setErro(mensagemDeErro(e2));
    } finally {
      setOcupado(null);
    }
  };

  const acao = async (tipo: 'remover' | 'endereco') => {
    setOcupado(tipo);
    try {
      const r =
        tipo === 'remover'
          ? await api.delete<{ nico: ConfigNico }>('/api/ajustes/nico')
          : await api.post<{ nico: ConfigNico }>('/api/ajustes/nico/novo-endereco');
      aoMudar(r.nico);
      if (tipo === 'endereco') toast.ok('Endereço novo criado. Atualize o webhook no provedor do WhatsApp.');
      else toast.ok(r.nico.configurado ? 'Chave do painel removida: voltou a valer a do .env' : 'Ray desligada');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
      setConfirmarEndereco(false);
    }
  };

  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>
          <Logo tamanho={22} animado={false} /> Ray (assistente com IA)
        </h2>
        {nico.configurado ? <span className="selo selo-ok">Ligado · Claude</span> : <span className="selo selo-alerta">Desligado</span>}
      </header>
      <p className="texto-suave">
        A Ray responde no chat do site (o botão no canto inferior direito) e no WhatsApp: vê, cria e atualiza tarefas em nome de quem está falando, com as mesmas
        regras do painel. Ele usa o Claude, da Anthropic: crie uma chave em console.anthropic.com → API Keys. A chave fica cifrada no
        servidor e nunca volta para o navegador.
      </p>

      {mostrarForm ? (
        <form className="form conexao-form" onSubmit={(e) => void salvar(e)}>
          {nico.chaveIlegivel && <p className="erro-form">A chave salva não pode mais ser lida (a chave do servidor mudou). Cole a chave de novo.</p>}
          <label className="campo">
            <span className="rotulo">Chave da API da Anthropic</span>
            <div className="senha-wrap">
              <input
                className="input"
                type={ver ? 'text' : 'password'}
                value={chave}
                onChange={(e) => setChave(e.target.value)}
                placeholder="sk-ant-…"
                autoComplete="new-password"
                spellCheck={false}
                maxLength={400}
                required
              />
              <button type="button" className="senha-olho" onClick={() => setVer((x) => !x)} aria-label={ver ? 'Esconder chave' : 'Mostrar chave'}>
                {ver ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          {erro && <p className="erro-form" role="alert">{erro}</p>}
          <div className="form-acoes form-acoes-esq">
            <button type="submit" className="btn btn-acao" disabled={ocupado !== null}>
              {ocupado === 'salvar' ? 'Salvando…' : 'Salvar chave'}
            </button>
            {nico.configurado && !nico.chaveIlegivel && (
              <button type="button" className="btn btn-quieto" onClick={() => setEditando(false)} disabled={ocupado !== null}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <dl className="conexao-dados">
            <div>
              <dt>Chave</dt>
              <dd><code>{nico.chaveMascarada}</code></dd>
            </div>
            <div>
              <dt>Modelo</dt>
              <dd>{nico.modelo}</dd>
            </div>
          </dl>
          {nico.origem === 'env' && <p className="campo-ajuda">Esta chave vem do arquivo .env do servidor. Se salvar outra aqui, a daqui passa a valer.</p>}
          <div className="form-acoes form-acoes-esq">
            <button type="button" className="btn btn-quieto" disabled={ocupado !== null} onClick={() => setEditando(true)}>
              <Pencil size={16} /> Trocar chave
            </button>
            {nico.origem === 'painel' && (
              <button type="button" className="btn btn-quieto texto-perigo" disabled={ocupado !== null} onClick={() => void acao('remover')}>
                <Unplug size={16} /> Desligar
              </button>
            )}
          </div>
        </>
      )}

      <div className="campo">
        <span className="rotulo">Endereço para receber o WhatsApp (webhook)</span>
        <div className="campo-copiar">
          <code>{endereco}</code>
          <button type="button" className="icone-btn" onClick={() => void copiar(endereco)} aria-label="Copiar endereço do webhook">
            <Copy size={16} />
          </button>
        </div>
        <p className="campo-ajuda">
          Cole este endereço no webhook da instância (Evolution Go, UAZAPI ou Evolution API), com o evento de mensagens ligado. Trate como
          senha: quem tiver o endereço consegue mandar mensagens para a Ray. Só números cadastrados em Equipe recebem resposta.
        </p>
        <div className="form-acoes form-acoes-esq">
          <button type="button" className="btn btn-p btn-quieto" disabled={ocupado !== null} onClick={() => setConfirmarEndereco(true)}>
            <RefreshCw size={14} /> Gerar endereço novo
          </button>
        </div>
      </div>

      {confirmarEndereco && (
        <Modal titulo="Gerar endereço novo?" aoFechar={() => setConfirmarEndereco(false)} largura={480}>
          <div className="form">
            <p>O endereço atual para de funcionar na hora. Depois, cole o novo no webhook do provedor do WhatsApp.</p>
            <div className="form-acoes">
              <button type="button" className="btn btn-quieto" onClick={() => setConfirmarEndereco(false)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-acao" disabled={ocupado !== null} onClick={() => void acao('endereco')}>
                Gerar novo
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

function Avisos({ l, aoMudar, fuso }: { l: Lembretes; aoMudar: (p: Partial<Lembretes>) => void; fuso: string }) {
  const [previa, setPrevia] = useState<{
    manha: { nome: string; temTelefone: boolean; texto: string | null }[];
    fimDia: string | null;
    semanal: string | null;
  } | null>(null);
  const verPrevia = async () => {
    try {
      setPrevia(await api.get('/api/ajustes/lembretes/previa'));
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    }
  };
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>Avisos e cobranças</h2>
        <span>fuso {fuso}</span>
      </header>
      <div className="ajustes-grade">
        <div className="pilha">
          <Interruptor ligado={l.avisar_nova_tarefa} aoMudar={(v) => aoMudar({ avisar_nova_tarefa: v })} rotulo="Avisar o gestor quando receber tarefa" dica="Mensagem com título, prazo e código (#12)." />
          <Interruptor ligado={l.avisar_ceo_conclusao} aoMudar={(v) => aoMudar({ avisar_ceo_conclusao: v })} rotulo="Avisar o Diretor quando um gestor concluir" />
          <Interruptor ligado={l.avisar_ceo_tentativa_falha} aoMudar={(v) => aoMudar({ avisar_ceo_tentativa_falha: v })} rotulo="Avisar o Diretor quando o gestor marcar que não resolveu" dica="Pode gerar muitas mensagens." />
        </div>
        <div className="pilha">
          <div className="linha-horario">
            <Interruptor ligado={l.manha_ativo} aoMudar={(v) => aoMudar({ manha_ativo: v })} rotulo="Resumo da manhã" dica="Cada pessoa recebe as atrasadas e as de hoje." />
            <input type="time" className="input input-hora" value={l.manha_hora} onChange={(e) => e.target.value && aoMudar({ manha_hora: e.target.value })} aria-label="Horário do resumo da manhã" />
          </div>
          <div className="linha-horario">
            <Interruptor ligado={l.fim_dia_ativo} aoMudar={(v) => aoMudar({ fim_dia_ativo: v })} rotulo="Resumo do fim do dia (Diretor)" dica="Placar por gestor e o que ficou atrasado." />
            <input type="time" className="input input-hora" value={l.fim_dia_hora} onChange={(e) => e.target.value && aoMudar({ fim_dia_hora: e.target.value })} aria-label="Horário do resumo do fim do dia" />
          </div>
          <div className="dias-semana" role="group" aria-label="Dias dos resumos">
            {DIAS.map((d, i) => {
              const on = l.dias.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  className={`alternador ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => aoMudar({ dias: on ? l.dias.filter((x) => x !== i) : [...l.dias, i].sort() })}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="form-acoes form-acoes-esq">
        <button type="button" className="btn btn-quieto" onClick={() => void verPrevia()}>
          <Eye size={16} /> Ver prévia das mensagens de hoje
        </button>
      </div>
      {previa && (
        <Modal titulo="Prévia dos resumos de hoje" aoFechar={() => setPrevia(null)} largura={640}>
          <div className="previas">
            {previa.manha.map((m) => (
              <div key={m.nome} className="previa">
                <h4>
                  Manhã · {m.nome} {!m.temTelefone && <span className="selo selo-alerta">sem WhatsApp</span>}
                </h4>
                <pre>{m.texto ?? 'Nada para hoje: não recebe mensagem.'}</pre>
              </div>
            ))}
            <div className="previa">
              <h4>Fim do dia · Diretor</h4>
              <pre>{previa.fimDia ?? 'Sem gestores cadastrados.'}</pre>
            </div>
            <div className="previa">
              <h4>Cobrança semanal · grupo</h4>
              <pre>{previa.semanal ?? 'Sem gestores cadastrados.'}</pre>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

const DIAS_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Cobrança semanal no grupo geral do WhatsApp: placar e pendências de cada gestor. */
function CobrancaGrupo({ l, aoMudar }: { l: Lembretes; aoMudar: (p: Partial<Lembretes>) => void | Promise<void> }) {
  const [grupo, setGrupo] = useState(l.grupo);
  const [enviando, setEnviando] = useState(false);
  const mudou = grupo.trim() !== l.grupo;
  const salvarGrupo = (e: FormEvent) => {
    e.preventDefault();
    void aoMudar({ grupo: grupo.trim(), ...(grupo.trim() ? {} : { semanal_ativo: false }) });
  };
  const enviarAgora = async () => {
    setEnviando(true);
    try {
      await api.post('/api/ajustes/whatsapp/grupo/enviar', {});
      toast.ok('Cobrança enviada para o grupo.');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  };
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>Cobrança semanal no grupo</h2>
        <span>{l.semanal_ativo && l.grupo ? `toda ${DIAS_NOME[l.semanal_dia]} às ${l.semanal_hora}` : 'desligada'}</span>
      </header>
      <p className="campo-ajuda grupo-intro">
        Manda no grupo geral do WhatsApp, por gestor: o que está atrasado, o que vence na semana e quanto foi concluído na semana
        passada. Os avisos no privado continuam como estão.
      </p>
      <div className="ajustes-grade">
        <form className="pilha" onSubmit={salvarGrupo}>
          <label className="campo">
            <span className="rotulo">ID do grupo</span>
            <div className="grupo-linha">
              <input
                className="input"
                value={grupo}
                onChange={(e) => setGrupo(e.target.value)}
                placeholder="120363012345678901@g.us"
                autoComplete="off"
                spellCheck={false}
                maxLength={60}
              />
              <button type="submit" className="btn btn-quieto" disabled={!mudou}>
                Salvar
              </button>
            </div>
            <span className="campo-ajuda">
              Aparece no painel do seu provedor (Evolution/UAZAPI), na lista de grupos da instância. O número que manda os avisos
              precisa estar no grupo.
            </span>
          </label>
        </form>
        <div className="pilha">
          <div className="linha-horario">
            <Interruptor
              ligado={l.semanal_ativo}
              aoMudar={(v) => {
                if (v && !l.grupo) {
                  toast.info('Salve o ID do grupo antes de ligar.');
                  return;
                }
                void aoMudar({ semanal_ativo: v });
              }}
              rotulo="Cobrança semanal"
              dica="Uma vez por semana, no dia e hora abaixo."
            />
            <input
              type="time"
              className="input input-hora"
              value={l.semanal_hora}
              onChange={(e) => e.target.value && void aoMudar({ semanal_hora: e.target.value })}
              aria-label="Horário da cobrança semanal"
            />
          </div>
          <div className="dias-semana" role="radiogroup" aria-label="Dia da cobrança semanal">
            {DIAS.map((d, i) => (
              <button
                key={d}
                type="button"
                role="radio"
                className={`alternador ${l.semanal_dia === i ? 'on' : ''}`}
                aria-checked={l.semanal_dia === i}
                onClick={() => void aoMudar({ semanal_dia: i })}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="form-acoes form-acoes-esq">
        <button type="button" className="btn btn-quieto" onClick={() => void enviarAgora()} disabled={enviando || !l.grupo}>
          <Users size={16} /> {enviando ? 'Enviando…' : 'Enviar a cobrança agora'}
        </button>
      </div>
    </section>
  );
}

function Integracao({ tokens, aoMudar }: { tokens: TokenApi[]; aoMudar: () => void }) {
  const [novo, setNovo] = useState<string | null>(null);
  const base = `${location.origin}/api/v1`;
  const criar = async () => {
    try {
      const r = await api.post<{ token: string }>('/api/tokens', { name: 'n8n' });
      setNovo(r.token);
      aoMudar();
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    }
  };
  const revogar = async (id: string) => {
    try {
      await api.delete(`/api/tokens/${id}`);
      toast.ok('Token revogado. O n8n com esse token para de funcionar.');
      aoMudar();
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    }
  };
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>
          <KeyRound size={18} /> Integração externa (API)
        </h2>
      </header>
      <p className="texto-suave">
        Opcional: a Ray já atende o WhatsApp sozinho. Use um token só se outro sistema (como um fluxo do n8n) precisar ler ou mudar
        tarefas. Ele só age em nome de quem está cadastrado em Equipe (pelo número do WhatsApp).
      </p>
      <div className="campo-copiar">
        <span className="rotulo">Endereço da API</span>
        <code>{base}</code>
        <button type="button" className="icone-btn" onClick={() => void copiar(base)} aria-label="Copiar endereço">
          <Copy size={16} />
        </button>
      </div>

      <ul className="tokens">
        {tokens.map((t) => (
          <li key={t.id}>
            <KeyRound size={16} />
            <span>
              <strong>{t.name}</strong> <code>{t.prefix}…</code>
              <small>
                criado {quandoFoi(t.created_at)}
                {t.created_by_name ? ` por ${t.created_by_name}` : ''} · {t.last_used_at ? `usado ${quandoFoi(t.last_used_at)}` : 'nunca usado'}
              </small>
            </span>
            <button type="button" className="btn btn-p btn-quieto texto-perigo" onClick={() => void revogar(t.id)}>
              <Trash2 size={14} /> Revogar
            </button>
          </li>
        ))}
        {!tokens.length && <li className="texto-suave">Nenhum token criado.</li>}
      </ul>
      <div className="form-acoes form-acoes-esq">
        <button type="button" className="btn btn-acao" onClick={() => void criar()}>
          <KeyRound size={16} /> Criar token
        </button>
      </div>

      {novo && (
        <Modal titulo="Token criado" aoFechar={() => setNovo(null)} largura={560}>
          <div className="form">
            <p>
              Copie agora: <strong>ele não aparece de novo</strong>. No n8n, crie uma credencial <em>Header Auth</em> com nome{' '}
              <code>Authorization</code> e valor <code>Bearer</code> + espaço + o token.
            </p>
            <div className="campo-copiar">
              <code className="token-cheio">{novo}</code>
              <button type="button" className="icone-btn" onClick={() => void copiar(`Bearer ${novo}`)} aria-label="Copiar valor do cabeçalho">
                <Copy size={16} />
              </button>
            </div>
            <div className="form-acoes">
              <button type="button" className="btn btn-acao" onClick={() => setNovo(null)}>
                Já copiei
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
