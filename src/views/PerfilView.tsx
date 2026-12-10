import { useState } from 'react';
import type { Eu } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { definirEu, recarregarPessoas, useEstado } from '../lib/store';
import { toast } from '../lib/toast';
import { telefoneBonito } from '../lib/rotulos';

export function PerfilView() {
  const { eu } = useEstado();
  if (!eu) return null;
  return (
    <div className="perfil">
      <Dados eu={eu} />
      <Senha />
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
