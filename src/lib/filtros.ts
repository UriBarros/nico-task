import type { Eu, Tarefa } from '../types';
import { hoje, somarDias } from './datas';

export const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export const estaAtrasada = (t: Tarefa, base = hoje()) => t.status !== 'done' && Boolean(t.due_date && t.due_date < base);

/** CEO escolhe de quem ver; gestor já recebe do servidor só o que é dele. */
export function daPessoa(tarefas: Tarefa[], filtroPessoa: string, eu: Eu | null) {
  if (!eu || eu.role !== 'ceo' || filtroPessoa === 'todos') return tarefas;
  return tarefas.filter((t) => t.assignee_id === filtroPessoa);
}

export function daBusca(tarefas: Tarefa[], busca: string) {
  const b = semAcento(busca.trim());
  if (!b) return tarefas;
  const n = b.replace(/^#/, '');
  return tarefas.filter(
    (t) =>
      semAcento(t.title).includes(b) ||
      (t.notes && semAcento(t.notes).includes(b)) ||
      String(t.seq) === n ||
      t.tags.some((g) => semAcento(g.name).includes(b)),
  );
}

export function deHoje(tarefas: Tarefa[], base = hoje()) {
  return tarefas.filter((t) => t.status !== 'done' && (t.due_date === base || t.is_focus_today) && !estaAtrasada(t, base));
}

export function atrasadas(tarefas: Tarefa[], base = hoje()) {
  return tarefas.filter((t) => estaAtrasada(t, base));
}

export function daCaixa(tarefas: Tarefa[]) {
  return tarefas.filter((t) => t.status === 'inbox');
}

export function proximosDias(tarefas: Tarefa[], base = hoje(), dias = 7) {
  const fim = somarDias(base, dias);
  return tarefas.filter((t) => t.due_date && t.due_date >= base && t.due_date <= fim);
}

export function concluidaNoDia(t: Tarefa, dia: string, diaDe: (iso: string) => string) {
  return t.status === 'done' && Boolean(t.completed_at) && diaDe(t.completed_at!) === dia;
}
