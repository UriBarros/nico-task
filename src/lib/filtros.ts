import type { Eu, Tarefa } from '../types';
import { hoje } from './datas';


export const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Aberta e com a bola do nosso lado: "Aguardando cliente" não conta como atraso nem como de hoje. */
export const cobravel = (t: Tarefa) => t.status !== 'done' && t.status !== 'waiting';

export const estaAtrasada = (t: Tarefa, base = hoje()) => cobravel(t) && Boolean(t.due_date && t.due_date < base);

/**
 * Diretor escolhe de quem ver; gestor já recebe do servidor só o que é dele.
 * filtroCliente: 'todos', 'sem' (sem cliente) ou o id do cliente.
 */
export function daPessoa(tarefas: Tarefa[], filtroPessoa: string, eu: Eu | null, filtroCliente = 'todos') {
  let r = tarefas;
  if (eu && eu.role === 'ceo' && filtroPessoa !== 'todos') r = r.filter((t) => t.assignee_id === filtroPessoa);
  if (filtroCliente === 'sem') r = r.filter((t) => !t.client_id);
  else if (filtroCliente !== 'todos') r = r.filter((t) => t.client_id === filtroCliente);
  return r;
}

export function daBusca(tarefas: Tarefa[], busca: string) {
  const b = semAcento(busca.trim());
  if (!b) return tarefas;
  const n = b.replace(/^#/, '');
  return tarefas.filter(
    (t) =>
      semAcento(t.title).includes(b) ||
      (t.notes && semAcento(t.notes).includes(b)) ||
      (t.client_name && semAcento(t.client_name).includes(b)) ||
      String(t.seq) === n ||
      t.tags.some((g) => semAcento(g.name).includes(b)),
  );
}

export function deHoje(tarefas: Tarefa[], base = hoje()) {
  return tarefas.filter((t) => cobravel(t) && (t.due_date === base || t.is_focus_today) && !estaAtrasada(t, base));
}

export function atrasadas(tarefas: Tarefa[], base = hoje()) {
  return tarefas.filter((t) => estaAtrasada(t, base));
}

export function concluidaNoDia(t: Tarefa, dia: string, diaDe: (iso: string) => string) {
  return t.status === 'done' && Boolean(t.completed_at) && diaDe(t.completed_at!) === dia;
}
