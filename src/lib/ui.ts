// Estado da interface (o que não é dado do servidor). Preferências ficam no navegador.
import { useSyncExternalStore } from 'react';

export type Tema = 'light' | 'dark';
export type VisaoTarefas = 'lista' | 'kanban' | 'calendario';

export interface EstadoUi {
  sidebarMini: boolean;
  menuAberto: boolean;
  tema: Tema;
  /** Diretor: ver as tarefas de todo mundo ("todos") ou de uma pessoa */
  filtroPessoa: string;
  /** Ver só um cliente: 'todos', 'sem' (sem cliente) ou o id do cliente */
  filtroCliente: string;
  mostrarConcluidas: boolean;
  /** Como ver as abas de Tarefas: lista, kanban ou calendário */
  visaoTarefas: VisaoTarefas;
  busca: string;
  tarefaAberta: string | null;
  novaTarefa: { aberta: boolean; due_date?: string | null; status?: string };
}

const CHAVE = 'nico-task:ui';

function lerPreferencias(): Partial<EstadoUi> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || '{}');
  } catch {
    return {};
  }
}

const prefs = lerPreferencias();
const temaInicial: Tema =
  prefs.tema === 'dark' || prefs.tema === 'light'
    ? prefs.tema
    : window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';

let ui: EstadoUi = {
  sidebarMini: Boolean(prefs.sidebarMini),
  menuAberto: false,
  tema: temaInicial,
  filtroPessoa: typeof prefs.filtroPessoa === 'string' ? prefs.filtroPessoa : 'todos',
  filtroCliente: typeof prefs.filtroCliente === 'string' ? prefs.filtroCliente : 'todos',
  mostrarConcluidas: Boolean(prefs.mostrarConcluidas),
  visaoTarefas: prefs.visaoTarefas === 'kanban' || prefs.visaoTarefas === 'calendario' ? prefs.visaoTarefas : 'lista',
  busca: '',
  tarefaAberta: null,
  novaTarefa: { aberta: false },
};

const ouvintes = new Set<() => void>();

export function definirUi(parcial: Partial<EstadoUi>) {
  ui = { ...ui, ...parcial };
  const { sidebarMini, tema, filtroPessoa, filtroCliente, mostrarConcluidas, visaoTarefas } = ui;
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ sidebarMini, tema, filtroPessoa, filtroCliente, mostrarConcluidas, visaoTarefas }));
  } catch {
    /* modo privado: tudo bem */
  }
  if (parcial.tema) aplicarTema(parcial.tema);
  ouvintes.forEach((f) => f());
}

export const lerUi = () => ui;

/** Ao sair: fecha menu, gaveta e formulário, limpa busca e filtro (o próximo a entrar pode ser outra pessoa). */
export function reiniciarUiDaSessao() {
  definirUi({ menuAberto: false, busca: '', filtroPessoa: 'todos', tarefaAberta: null, novaTarefa: { aberta: false } });
}

export function useUi(): EstadoUi {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => ui,
  );
}

export function aplicarTema(tema: Tema) {
  const html = document.documentElement;
  html.classList.add('sem-transicao');
  html.dataset.theme = tema;
  html.classList.toggle('dark', tema === 'dark');
  requestAnimationFrame(() => requestAnimationFrame(() => html.classList.remove('sem-transicao')));
}

export const abrirTarefa = (id: string) => definirUi({ tarefaAberta: id });
export const fecharTarefa = () => definirUi({ tarefaAberta: null });
export const abrirNovaTarefa = (preset: { due_date?: string | null; status?: string } = {}) =>
  definirUi({ novaTarefa: { aberta: true, ...preset } });
export const fecharNovaTarefa = () => definirUi({ novaTarefa: { aberta: false } });

aplicarTema(ui.tema);
