import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Camera, RefreshCw, Trash2, Unplug } from 'lucide-react';
import type { Eu } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { definirEu, recarregarPessoas, useEstado } from '../lib/store';
import { toast } from '../lib/toast';
import { telefoneBonito } from '../lib/rotulos';
import { useCarregar } from '../lib/useCarregar';
import { prepararFoto } from '../lib/foto';
import { Avatar } from '../components/Kit';

export function PerfilView() {
  const { eu } = useEstado();
  if (!eu) return null;
  return (
    <div className="perfil">
      <Dados eu={eu} />
      <GoogleAgenda />
      <Senha />
    </div>
  );
}

interface EstadoGoogle {
  configurado: boolean;
  conectado: boolean;
  email: string | null;
  conectadoEm: string | null;
  erro: string | null;
  urlDeRetorno: string;
}

const AVISOS_GOOGLE: Record<string, [ 'ok' | 'erro' | 'info', string ]> = {
  ok: ['ok', 'Google Agenda conectada. Suas demandas com prazo vão aparecer na agenda.'],
  erro: ['erro', 'Não deu para conectar o Google Agenda. Tente de novo.'],
  cancelado: ['info', 'Conexão com o Google cancelada.'],
  nao_configurado: ['erro', 'O Google Agenda ainda não foi configurado no servidor.'],
};

/** Cada pessoa conecta a própria agenda; o sentido é só to-do → Google. */
function GoogleAgenda() {
  const { dados, erro, setDados } = useCarregar(() => api.get<{ google: EstadoGoogle }>('/api/google'));
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const aviso = q.get('google');
    if (!aviso) return;
    const [tipo, texto] = AVISOS_GOOGLE[aviso] ?? ['info', 'Pronto.'];
    toast[tipo](texto);
    history.replaceState(null, '', location.pathname);
    if (aviso === 'ok') void recarregarPessoas();
  }, []);

  const sincronizar = async () => {
    setOcupado(true);
    try {
      const r = await api.post<{ enviados: number; erros: number; google: EstadoGoogle }>('/api/google/sincronizar');
      setDados({ google: r.google });
      if (r.erros) toast.erro(`${r.enviados} enviada(s), ${r.erros} com erro. Veja a mensagem abaixo.`);
      else toast.ok(r.enviados ? `${r.enviados} demanda(s) na sua agenda.` : 'Nenhuma demanda com prazo para enviar.');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };

  const desconectar = async () => {
    if (!confirm('Desconectar o Google Agenda? Os eventos já criados ficam na sua agenda, mas param de ser atualizados.')) return;
    setOcupado(true);
    try {
      setDados(await api.delete<{ google: EstadoGoogle }>('/api/google'));
      await recarregarPessoas();
      toast.ok('Google Agenda desconectada.');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };

  const g = dados?.google;
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>
          <CalendarDays size={18} /> Google Agenda
        </h2>
        {g?.conectado ? <span className="selo selo-ok">conectada</span> : <span>não conectada</span>}
      </header>
      {erro && <p className="erro-form">{erro}</p>}
      {g && !g.configurado && (
        <p className="campo-ajuda">
          Ainda não está disponível: o administrador precisa colocar o <code>GOOGLE_CLIENT_ID</code> e o{' '}
          <code>GOOGLE_CLIENT_SECRET</code> no .env do servidor. No Google Cloud, cadastre este endereço de retorno:{' '}
          <code>{g.urlDeRetorno}</code>
        </p>
      )}
      {g?.configurado && !g.conectado && (
        <>
          <p className="campo-ajuda">
            Conecte sua conta Google e cada demanda sua com prazo vira um evento de dia inteiro na sua agenda. Quando o prazo muda, a
            demanda é concluída ou passada para outra pessoa, a agenda acompanha.
          </p>
          <div className="form-acoes form-acoes-esq">
            <a className="btn btn-acao" href="/api/google/conectar">
              <CalendarDays size={16} /> Conectar Google Agenda
            </a>
          </div>
        </>
      )}
      {g?.conectado && (
        <>
          <p className="campo-ajuda">
            Conectada a <strong>{g.email ?? 'sua conta Google'}</strong>. Demandas novas e alterações vão sozinhas para a agenda; use
            sincronizar para mandar as que já existiam.
          </p>
          {g.erro && <p className="erro-form">{g.erro}</p>}
          <div className="form-acoes form-acoes-esq">
            <button type="button" className="btn btn-acao" onClick={() => void sincronizar()} disabled={ocupado}>
              <RefreshCw size={16} /> Sincronizar agora
            </button>
            <button type="button" className="btn btn-quieto texto-perigo" onClick={() => void desconectar()} disabled={ocupado}>
              <Unplug size={16} /> Desconectar
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** Foto de perfil: aparece na Equipe, nas tarefas e na barra lateral. */
function FotoPerfil({ eu }: { eu: Eu }) {
  const { pessoas } = useEstado();
  const temFoto = Boolean(pessoas.find((p) => p.id === eu.id)?.foto);
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setOcupado(true);
    try {
      const imagem = await prepararFoto(arquivo);
      await api.put('/api/eu/foto', { imagem });
      await recarregarPessoas();
      toast.ok('Foto atualizada');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
      if (entrada.current) entrada.current.value = '';
    }
  };

  const remover = async () => {
    if (!confirm('Remover sua foto? No lugar dela voltam as suas iniciais.')) return;
    setOcupado(true);
    try {
      await api.delete('/api/eu/foto');
      await recarregarPessoas();
      toast.ok('Foto removida');
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="foto-perfil">
      <Avatar id={eu.id} nome={eu.name} tamanho="xl" />
      <div className="foto-perfil-texto">
        <strong>Foto de perfil</strong>
        <small>Aparece para a equipe nas tarefas e na tela Equipe. JPG, PNG ou WebP.</small>
        <div className="foto-perfil-acoes">
          <button type="button" className="btn btn-p" disabled={ocupado} onClick={() => entrada.current?.click()}>
            <Camera size={14} /> {temFoto ? 'Trocar foto' : 'Anexar foto'}
          </button>
          {temFoto && (
            <button type="button" className="btn btn-p btn-quieto" disabled={ocupado} onClick={() => void remover()}>
              <Trash2 size={14} /> Remover
            </button>
          )}
        </div>
      </div>
      <input
        ref={entrada}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => void enviar(e.target.files?.[0])}
      />
    </div>
  );
}

function Dados({ eu }: { eu: Eu }) {
  const [nome, setNome] = useState(eu.name);
  const [telefone, setTelefone] = useState(eu.phone ? telefoneBonito(eu.phone) : '');
  const [erro, setErro] = useState('');
  const salvar = async () => {
    setErro('');
    try {
      const r = await api.patch<{ pessoa: Eu }>('/api/eu', { name: nome, phone: telefone || null });
      definirEu({ ...eu, name: r.pessoa.name, phone: r.pessoa.phone });
      await recarregarPessoas();
      toast.ok('Perfil salvo');
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>Seus dados</h2>
        <span>{eu.email}</span>
      </header>
      <FotoPerfil eu={eu} />
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <label className="campo">
          <span className="rotulo">Nome</span>
          <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={120} />
        </label>
        <label className="campo">
          <span className="rotulo">WhatsApp</span>
          <input className="input" type="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(85) 98888-7777" />
          <small className="campo-ajuda">Recebe os avisos de tarefa e conversa com a IA por esse número.</small>
        </label>
        {erro && <p className="erro-form">{erro}</p>}
        <div className="form-acoes form-acoes-esq">
          <button type="submit" className="btn btn-acao">
            Salvar
          </button>
        </div>
      </form>
    </section>
  );
}

function Senha() {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirma, setConfirma] = useState('');
  const [erro, setErro] = useState('');
  const salvar = async () => {
    setErro('');
    if (nova !== confirma) {
      setErro('A confirmação não bate com a nova senha.');
      return;
    }
    try {
      await api.patch('/api/eu', { currentPassword: atual, password: nova });
      setAtual('');
      setNova('');
      setConfirma('');
      toast.ok('Senha trocada. Outros aparelhos conectados foram desconectados.');
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };
  return (
    <section className="painel">
      <header className="painel-cabeca">
        <h2>Trocar senha</h2>
      </header>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <label className="campo">
          <span className="rotulo">Senha atual</span>
          <input className="input" type="password" value={atual} onChange={(e) => setAtual(e.target.value)} required autoComplete="current-password" />
        </label>
        <div className="grade-2">
          <label className="campo">
            <span className="rotulo">Nova senha</span>
            <input className="input" type="password" value={nova} onChange={(e) => setNova(e.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" />
          </label>
          <label className="campo">
            <span className="rotulo">Confirmar</span>
            <input className="input" type="password" value={confirma} onChange={(e) => setConfirma(e.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" />
          </label>
        </div>
        <small className="campo-ajuda">Mínimo 8 caracteres, com letra e número.</small>
        {erro && <p className="erro-form">{erro}</p>}
        <div className="form-acoes form-acoes-esq">
          <button type="submit" className="btn btn-acao">
            Trocar senha
          </button>
        </div>
      </form>
    </section>
  );
}
