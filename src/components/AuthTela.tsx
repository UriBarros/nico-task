import { useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import type { Eu } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { Logo } from './Logo';

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

function problemaNaSenha(s: string) {
  if (s.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (s.length > 72) return 'A senha pode ter no máximo 72 caracteres.';
  if (!/[a-zA-Z]/.test(s) || !/\d/.test(s)) return 'A senha precisa ter pelo menos uma letra e um número.';
  return null;
}

function CampoSenha({ valor, aoMudar, novo = false }: { valor: string; aoMudar: (v: string) => void; novo?: boolean }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="senha-wrap">
      <input
        className="input"
        type={ver ? 'text' : 'password'}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        autoComplete={novo ? 'new-password' : 'current-password'}
        maxLength={72}
        required
      />
      <button type="button" className="senha-olho" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Esconder senha' : 'Mostrar senha'}>
        {ver ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

export function AuthTela({ primeiraConta, aoEntrar }: { primeiraConta: boolean; aoEntrar: (eu: Eu) => void }) {
  const [esqueci, setEsqueci] = useState(false);
  return (
    <main className="auth">
      <div className="auth-pontos" aria-hidden="true" />
      <div className="auth-cartao">
        <div className="auth-marca">
          <Logo tamanho={44} />
          <div>
            <strong>Central de Tarefas IA</strong>
            <span>Nico Task</span>
          </div>
          <span className="auth-selo">
            <ShieldCheck size={12} /> Conexão protegida
          </span>
        </div>
        {primeiraConta ? (
          <PrimeiraConta aoEntrar={aoEntrar} />
        ) : esqueci ? (
          <div className="auth-form">
            <div className="auth-cabeca">
              <h1>Esqueci minha senha</h1>
              <p>
                Gestor: peça ao Diretor para redefinir sua senha em <strong>Equipe</strong>. Diretor: no servidor, rode{' '}
                <code>npm run redefinir-senha</code> e siga as instruções.
              </p>
            </div>
            <button type="button" className="btn" onClick={() => setEsqueci(false)}>
              Voltar para entrar
            </button>
          </div>
        ) : (
          <Entrar aoEntrar={aoEntrar} aoEsquecer={() => setEsqueci(true)} />
        )}
      </div>
    </main>
  );
}

function Entrar({ aoEntrar, aoEsquecer }: { aoEntrar: (eu: Eu) => void; aoEsquecer: () => void }) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    if (!emailOk(email)) return setErro('Digite um e-mail válido.');
    if (!senha) return setErro('Digite a senha.');
    setErro('');
    setEnviando(true);
    try {
      const r = await api.post<{ pessoa: Eu }>('/api/entrar', { email: email.trim(), password: senha });
      aoEntrar(r.pessoa);
    } catch (e) {
      setErro(mensagemDeErro(e));
      setEnviando(false);
    }
  };

  return (
    <form
      className="auth-form"
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
      noValidate
    >
      <div className="auth-cabeca">
        <h1>Entrar</h1>
        <p>Use o e-mail e a senha que o Diretor cadastrou para você.</p>
      </div>
      <label className="campo">
        <span className="rotulo">E-mail</span>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus required />
      </label>
      <label className="campo">
        <span className="rotulo rotulo-linha">
          Senha
          <button type="button" className="link" onClick={aoEsquecer}>
            Esqueci minha senha
          </button>
        </span>
        <CampoSenha valor={senha} aoMudar={setSenha} />
      </label>
      {erro && (
        <p className="erro-form" role="alert">
          {erro}
        </p>
      )}
      <button type="submit" className="btn btn-acao btn-largo" disabled={enviando}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}

function PrimeiraConta({ aoEntrar }: { aoEntrar: (eu: Eu) => void }) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [telefone, setTelefone] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    if (!nome.trim()) return setErro('Digite seu nome.');
    if (!emailOk(email)) return setErro('Digite um e-mail válido.');
    const p = problemaNaSenha(senha);
    if (p) return setErro(p);
    setErro('');
    setEnviando(true);
    try {
      const r = await api.post<{ pessoa: Eu }>('/api/primeira-conta', {
        name: nome,
        email: email.trim(),
        password: senha,
        phone: telefone || null,
      });
      aoEntrar(r.pessoa);
    } catch (e) {
      setErro(mensagemDeErro(e));
      setEnviando(false);
    }
  };

  return (
    <form
      className="auth-form"
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
      noValidate
    >
      <div className="auth-cabeca">
        <h1>Criar a conta do Diretor</h1>
        <p>É a primeira conta do sistema. Depois você cadastra os gestores em Equipe.</p>
      </div>
      <label className="campo">
        <span className="rotulo">Seu nome</span>
        <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus maxLength={120} required />
      </label>
      <label className="campo">
        <span className="rotulo">E-mail</span>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      <label className="campo">
        <span className="rotulo">WhatsApp (opcional)</span>
        <input className="input" type="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(85) 98888-7777" />
      </label>
      <label className="campo">
        <span className="rotulo">Senha</span>
        <CampoSenha valor={senha} aoMudar={setSenha} novo />
        <small className="campo-ajuda">Mínimo 8 caracteres, com letra e número.</small>
      </label>
      {erro && (
        <p className="erro-form" role="alert">
          {erro}
        </p>
      )}
      <button type="submit" className="btn btn-acao btn-largo" disabled={enviando}>
        {enviando ? 'Criando…' : 'Criar conta e entrar'}
      </button>
    </form>
  );
}
