import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Status } from '../types';
import { criarTarefa, useEstado } from '../lib/store';
import { useUi } from '../lib/ui';
import { primeiroNome } from '../lib/rotulos';

export const ID_NOVA_TAREFA = 'nova-tarefa-input';

/**
 * Campo "Adicionar tarefa" no topo das listas. Enter cria. O Diretor escolhe ao lado
 * para quem vai (padrão: a pessoa filtrada no topo, ou ele mesmo).
 */
export function AddTaskInline({ dueDate = null, status }: { dueDate?: string | null; status?: Status }) {
  const { eu, pessoas } = useEstado();
  const { filtroPessoa } = useUi();
  const [titulo, setTitulo] = useState('');
  const padrao = eu?.role === 'ceo' && filtroPessoa !== 'todos' ? filtroPessoa : (eu?.id ?? '');
  const [para, setPara] = useState<string | null>(null);
  const responsavel = para ?? padrao;
  if (!eu) return null;
  const ativos = pessoas.filter((p) => p.active);

  const enviar = () => {
    const t = titulo.trim();
    if (!t) return;
    setTitulo('');
    const paraOutro = responsavel !== eu.id;
    void criarTarefa({
      title: t,
      due_date: dueDate,
      assignee_id: responsavel,
      // Tarefa passada para alguém cai na caixa de entrada dele; a própria já vai para "A fazer"
      status: status ?? (paraOutro ? 'inbox' : 'todo'),
    });
  };

  return (
    <form
      className="add-inline"
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
    >
      <Plus size={18} className="add-inline-icone" aria-hidden="true" />
      <input
        id={ID_NOVA_TAREFA}
        className="add-inline-input"
        placeholder="Adicionar tarefa… (Enter para salvar · atalho N)"
        value={titulo}
        maxLength={300}
        onChange={(e) => setTitulo(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setTitulo('');
            (e.target as HTMLInputElement).blur();
          }
        }}
        aria-label="Título da nova tarefa"
      />
      {eu.role === 'ceo' && ativos.length > 1 && (
        <select className="add-inline-para" value={responsavel} onChange={(e) => setPara(e.target.value)} aria-label="Responsável">
          {ativos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === eu.id ? 'Para mim' : `Para ${primeiroNome(p.name)}`}
            </option>
          ))}
        </select>
      )}
      <button type="submit" className="btn btn-acao btn-p" disabled={!titulo.trim()}>
        Adicionar
      </button>
    </form>
  );
}
