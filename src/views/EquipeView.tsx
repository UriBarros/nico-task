import { useState } from 'react';
import { CalendarDays, KeyRound, Mail, Pencil, Phone, Plus, Power, UserPlus } from 'lucide-react';
import { nomeDoPapel, type Pessoa } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { recarregarPessoas, useEstado } from '../lib/store';
import { toast } from '../lib/toast';
import { estaAtrasada } from '../lib/filtros';
import { telefoneBonito } from '../lib/rotulos';
import { Avatar, Modal, Vazio, corDe } from '../components/Kit';

type Edicao = { modo: 'nova' } | { modo: 'editar'; p: Pessoa } | { modo: 'senha'; p: Pessoa } | null;

export function EquipeView() {
  const { pessoas, tarefas, eu } = useEstado();
  const [edicao, setEdicao] = useState<Edicao>(null);
  if (!eu) return null;

  const alternarAtivo = async (p: Pessoa) => {
    try {
      await api.patch(`/api/pessoas/${p.id}`, { active: !p.active });
      toast.ok(p.active ? `${p.name} desativado(a)` : `${p.name} reativado(a)`);
      await recarregarPessoas();
    } catch (e) {
      toast.erro(mensagemDeErro(e));
    }
  };

  return (
    <div className="equipe-view">
      <div className="barra-ferramentas">
        <span className="contagem">
          {(() => {
            const n = pessoas.filter((p) => p.active).length;
            return n === 1 ? '1 pessoa ativa' : `${n} pessoas ativas`;
          })()}
        </span>
        <button type="button" className="btn btn-acao" onClick={() => setEdicao({ modo: 'nova' })}>
          <UserPlus size={16} /> Adicionar gestor
        </button>
      </div>

      {pessoas.length <= 1 && (
        <Vazio icone={<UserPlus size={22} />} titulo="Cadastre os gestores" texto="Cada gestor entra com o próprio e-mail e senha e vê só as tarefas dele. Com o WhatsApp cadastrado, ele recebe os avisos e pode responder por lá." />
      )}

      <div className="pessoas-grade">
        {pessoas.map((p) => {
          const dela = tarefas.filter((t) => t.assignee_id === p.id && t.status !== 'done');
          const atrasadas = dela.filter((t) => estaAtrasada(t)).length;
          return (
            <article key={p.id} className={`pessoa-cartao tom-${corDe(p.id)} ${p.active ? '' : 'inativa'}`}>
              <header className="pc-topo">
                <Avatar id={p.id} nome={p.name} tamanho="xl" />
                <div className="pc-quem">
                  <h3>{p.name}</h3>
                  <div className="pc-selos">
                    <span className={`pc-papel ${p.role === 'ceo' ? 'pc-papel-diretor' : ''}`}>{nomeDoPapel(p)}</span>
                    {p.id === eu.id && <span className="pc-selo">você</span>}
                    {!p.active && <span className="pc-selo pc-selo-off">desativado</span>}
                  </div>
                </div>
              </header>

              <div className="pc-numeros">
                <div>
                  <strong>{dela.length}</strong>
                  <span>em aberto</span>
                </div>
                <div className={atrasadas > 0 ? 'pc-perigo' : ''}>
                  <strong>{atrasadas}</strong>
                  <span>{atrasadas === 1 ? 'atrasada' : 'atrasadas'}</span>
                </div>
              </div>

              <ul className="pc-contatos">
                <li title={p.email}>
                  <Mail size={15} aria-hidden="true" />
                  <span>{p.email}</span>
                </li>
                <li className={p.phone ? '' : 'pc-alerta'}>
                  <Phone size={15} aria-hidden="true" />
                  <span>{p.phone ? telefoneBonito(p.phone) : 'Sem WhatsApp: não recebe avisos'}</span>
                </li>
                <li className={p.google ? 'pc-ok' : 'pc-suave'}>
                  <CalendarDays size={15} aria-hidden="true" />
                  <span>{p.google ? 'Google Agenda conectada' : 'Google Agenda não conectada'}</span>
                </li>
              </ul>

              <footer className="pc-acoes">
                <button type="button" className="pc-acao" onClick={() => setEdicao({ modo: 'editar', p })}>
                  <Pencil size={14} /> Editar
                </button>
                <button type="button" className="pc-acao" onClick={() => setEdicao({ modo: 'senha', p })}>
                  <KeyRound size={14} /> Senha
                </button>
                {p.id !== eu.id && (
                  <button type="button" className={`pc-acao ${p.active ? 'pc-acao-perigo' : ''}`} onClick={() => void alternarAtivo(p)}>
                    <Power size={14} /> {p.active ? 'Desativar' : 'Reativar'}
                  </button>
                )}
              </footer>
            </article>
          );
        })}
      </div>

      {edicao?.modo === 'nova' && <FormPessoa aoFechar={() => setEdicao(null)} />}
      {edicao?.modo === 'editar' && <FormPessoa p={edicao.p} aoFechar={() => setEdicao(null)} />}
      {edicao?.modo === 'senha' && <FormSenha p={edicao.p} aoFechar={() => setEdicao(null)} />}
    </div>
  );
}

function FormPessoa({ p, aoFechar }: { p?: Pessoa; aoFechar: () => void }) {
  const [nome, setNome] = useState(p?.name ?? '');
  const [email, setEmail] = useState(p?.email ?? '');
  const [telefone, setTelefone] = useState(p?.phone ? telefoneBonito(p.phone) : '');
  // O formulário tem 3 opções; Desenvolvedor grava role ceo + cargo desenvolvedor
  type Opcao = 'gestor' | 'ceo' | 'desenvolvedor';
  const [papel, setPapel] = useState<Opcao>(p?.role === 'ceo' ? (p.cargo === 'desenvolvedor' ? 'desenvolvedor' : 'ceo') : 'gestor');
  const role = papel === 'gestor' ? 'gestor' : 'ceo';
  const cargo = papel === 'desenvolvedor' ? 'desenvolvedor' : null;
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    setErro('');
    setSalvando(true);
    try {
      if (p) {
        await api.patch(`/api/pessoas/${p.id}`, { name: nome, email, phone: telefone || null, role, cargo });
        toast.ok('Dados salvos');
      } else {
        await api.post('/api/pessoas', { name: nome, email, phone: telefone || null, role, cargo, password: senha });
        toast.ok(`${nome} cadastrado(a). Passe o e-mail e a senha para a pessoa.`);
      }
      await recarregarPessoas();
      aoFechar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal titulo={p ? `Editar ${p.name}` : 'Adicionar gestor'} aoFechar={aoFechar}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <label className="campo">
          <span className="rotulo">Nome</span>
          <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus required maxLength={120} />
        </label>
        <label className="campo">
          <span className="rotulo">E-mail (login)</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" />
        </label>
        <label className="campo">
          <span className="rotulo">
            <Phone size={12} /> WhatsApp
          </span>
          <input className="input" type="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(85) 98888-7777" />
          <small className="campo-ajuda">É por esse número que a pessoa recebe os avisos e conversa com a IA.</small>
        </label>
        <label className="campo">
          <span className="rotulo">Papel</span>
          <select className="select" value={papel} onChange={(e) => setPapel(e.target.value as Opcao)}>
            <option value="gestor">Gestor: vê só as tarefas dele</option>
            <option value="ceo">Diretor: vê tudo e passa tarefas</option>
            <option value="desenvolvedor">Desenvolvedor: mesmo acesso do Diretor</option>
          </select>
        </label>
        {!p && (
          <label className="campo">
            <span className="rotulo">Senha provisória</span>
            <input className="input" type="text" value={senha} onChange={(e) => setSenha(e.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" />
            <small className="campo-ajuda">Mínimo 8 caracteres, com letra e número. A pessoa troca em Meu perfil.</small>
          </label>
        )}
        {erro && <p className="erro-form">{erro}</p>}
        <div className="form-acoes">
          <button type="button" className="btn btn-quieto" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-acao" disabled={salvando}>
            {p ? 'Salvar' : (
              <>
                <Plus size={16} /> Cadastrar
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FormSenha({ p, aoFechar }: { p: Pessoa; aoFechar: () => void }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const salvar = async () => {
    setErro('');
    try {
      await api.patch(`/api/pessoas/${p.id}`, { password: senha });
      toast.ok(`Senha de ${p.name} redefinida. As sessões abertas dela foram encerradas.`);
      aoFechar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };
  return (
    <Modal titulo={`Nova senha para ${p.name}`} aoFechar={aoFechar} largura={420}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <label className="campo">
          <span className="rotulo">Nova senha</span>
          <input className="input" type="text" value={senha} onChange={(e) => setSenha(e.target.value)} autoFocus minLength={8} maxLength={72} required autoComplete="new-password" />
          <small className="campo-ajuda">Mínimo 8 caracteres, com letra e número.</small>
        </label>
        {erro && <p className="erro-form">{erro}</p>}
        <div className="form-acoes">
          <button type="button" className="btn btn-quieto" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-acao">
            Redefinir senha
          </button>
        </div>
      </form>
    </Modal>
  );
}
