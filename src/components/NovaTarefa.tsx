import { useId, useState } from 'react';
import type { Prioridade, Status } from '../types';
import { clientePorNome, criarTarefa, useEstado } from '../lib/store';
import { fecharNovaTarefa, useUi } from '../lib/ui';
import { ListaClientes, Modal, PopoverData, PopoverPrioridade } from './Kit';
import { STATUS_LABELS, STATUS_ORDEM } from '../lib/rotulos';

/** Modal "Nova tarefa" (atalho N fora das listas, clique num dia do calendário, botão da barra lateral). */
export function NovaTarefa() {
  const { novaTarefa, filtroPessoa, filtroCliente } = useUi();
  const { eu, pessoas, clientes } = useEstado();
  if (!novaTarefa.aberta || !eu) return null;
  return (
    <FormNovaTarefa
      key={JSON.stringify(novaTarefa)}
      dueInicial={novaTarefa.due_date ?? null}
      statusInicial={(novaTarefa.status as Status) || null}
      responsavelInicial={eu.role === 'ceo' && filtroPessoa !== 'todos' ? filtroPessoa : eu.id}
      clienteInicial={clientes.find((c) => c.id === filtroCliente)?.name ?? ''}
      euId={eu.id}
      ehCeo={eu.role === 'ceo'}
      pessoas={pessoas.filter((p) => p.active)}
    />
  );
}

function FormNovaTarefa({
  dueInicial,
  statusInicial,
  responsavelInicial,
  clienteInicial,
  euId,
  ehCeo,
  pessoas,
}: {
  dueInicial: string | null;
  statusInicial: Status | null;
  responsavelInicial: string;
  clienteInicial: string;
  euId: string;
  ehCeo: boolean;
  pessoas: { id: string; name: string }[];
}) {
  const [titulo, setTitulo] = useState('');
  const [notas, setNotas] = useState('');
  const [due, setDue] = useState<string | null>(dueInicial);
  const [prioridade, setPrioridade] = useState<Prioridade>('none');
  const [responsavel, setResponsavel] = useState(responsavelInicial);
  const [status, setStatus] = useState<Status | null>(statusInicial);
  const [cliente, setCliente] = useState(clienteInicial);
  const [erro, setErro] = useState('');
  const idLista = useId();

  const salvar = async () => {
    const t = titulo.trim();
    if (!t) {
      setErro('Dê um título para a tarefa.');
      return;
    }
    const paraOutro = responsavel !== euId;
    // Cliente digitado que ainda não existe vira cliente novo
    const clientId = cliente.trim() ? await clientePorNome(cliente) : null;
    if (cliente.trim() && !clientId) return;
    void criarTarefa({
      title: t,
      notes: notas.trim() || null,
      due_date: due,
      priority: prioridade,
      assignee_id: responsavel,
      client_id: clientId,
      status: status ?? (paraOutro ? 'inbox' : 'todo'),
    });
    fecharNovaTarefa();
  };

  return (
    <Modal titulo="Nova tarefa" aoFechar={fecharNovaTarefa}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <label className="campo">
          <span className="rotulo">Título</span>
          <input
            autoFocus
            className="input"
            value={titulo}
            maxLength={300}
            onChange={(e) => {
              setTitulo(e.target.value);
              setErro('');
            }}
            placeholder="Ex.: Ligar para o fornecedor de embalagens"
          />
        </label>
        {erro && <p className="erro-form">{erro}</p>}
        <label className="campo">
          <span className="rotulo">Detalhes (opcional)</span>
          <textarea className="textarea" rows={3} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </label>
        <div className="grade-2">
          {ehCeo && (
            <label className="campo">
              <span className="rotulo">Responsável</span>
              <select className="select" value={responsavel} onChange={(e) => setResponsavel(e.target.value)}>
                {pessoas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === euId ? `${p.name} (eu)` : p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="campo">
            <span className="rotulo">Cliente / loja</span>
            <input
              className="input"
              list={idLista}
              value={cliente}
              maxLength={80}
              placeholder="Ex.: Mahalo (opcional)"
              onChange={(e) => setCliente(e.target.value)}
            />
            <ListaClientes id={idLista} />
          </label>
          <div className="campo">
            <span className="rotulo">Prazo</span>
            <PopoverData valor={due} aoEscolher={setDue} />
          </div>
          <div className="campo">
            <span className="rotulo">Prioridade</span>
            <PopoverPrioridade valor={prioridade} aoEscolher={setPrioridade} />
          </div>
          {statusInicial && (
            <label className="campo">
              <span className="rotulo">Status</span>
              <select className="select" value={status ?? 'todo'} onChange={(e) => setStatus(e.target.value as Status)}>
                {STATUS_ORDEM.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="form-acoes">
          <button type="button" className="btn btn-quieto" onClick={fecharNovaTarefa}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-acao">
            Criar tarefa
          </button>
        </div>
      </form>
    </Modal>
  );
}
