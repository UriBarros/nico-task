// Dados do painel: tarefas, pessoas e quem está logado. Toda leitura passa por aqui
// (nada de fetch solto em componente) e toda escrita é otimista: a tela muda na hora,
// e se o servidor recusar, volta como estava e aparece o erro.
import { useSyncExternalStore } from 'react';
import { api, mensagemDeErro } from './api';
import { toast } from './toast';
import type { Cliente, Eu, Pessoa, Tarefa, TarefaEditavel } from '../types';

export interface Estado {
  eu: Eu | null;
  tarefas: Tarefa[];
  pessoas: Pessoa[];
  clientes: Cliente[];
  carregado: boolean;
  erroCarga: string | null;
}

let estado: Estado = { eu: null, tarefas: [], pessoas: [], clientes: [], carregado: false, erroCarga: null };
const ouvintes = new Set<() => void>();

function definir(parcial: Partial<Estado>) {
  estado = { ...estado, ...parcial };
  ouvintes.forEach((f) => f());
}

export const lerEstado = () => estado;

export function useEstado(): Estado {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => estado,
  );
}

export function definirEu(eu: Eu | null) {
  definir({ eu });
}

export function limparTudo() {
  definir({ eu: null, tarefas: [], pessoas: [], clientes: [], carregado: false, erroCarga: null });
}

// ─── Carga ──────────────────────────────────────────────────────────────────
let mutacoesEmVoo = 0;

export async function carregarTudo({ silencioso = false } = {}) {
  try {
    const [t, p, c] = await Promise.all([
      api.get<{ tarefas: Tarefa[] }>('/api/tarefas'),
      api.get<{ pessoas: Pessoa[] }>('/api/pessoas'),
      api.get<{ clientes: Cliente[] }>('/api/clientes'),
    ]);
    // Não atropela uma edição que ainda está indo para o servidor
    if (mutacoesEmVoo > 0) return;
    definir({ tarefas: t.tarefas, pessoas: p.pessoas, clientes: c.clientes, carregado: true, erroCarga: null });
  } catch (e) {
    if (!silencioso) definir({ carregado: true, erroCarga: mensagemDeErro(e) });
  }
}

/** Atualiza sozinho a cada 30s e ao voltar para a aba (tarefas criadas pelo WhatsApp aparecem). */
export function manterAtualizado(): () => void {
  const tick = () => {
    if (document.visibilityState === 'visible') void carregarTudo({ silencioso: true });
  };
  const timer = window.setInterval(tick, 30_000);
  window.addEventListener('focus', tick);
  document.addEventListener('visibilitychange', tick);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', tick);
    document.removeEventListener('visibilitychange', tick);
  };
}

export async function recarregarPessoas() {
  try {
    const p = await api.get<{ pessoas: Pessoa[] }>('/api/pessoas');
    definir({ pessoas: p.pessoas });
  } catch (e) {
    toast.erro(mensagemDeErro(e));
  }
}

/** Troca um cliente na lista (depois que o Diretor mexe nele na aba Clientes). */
export function guardarCliente(cliente: Cliente) {
  definir({ clientes: estado.clientes.map((c) => (c.id === cliente.id ? cliente : c)) });
}

/** Acha o cliente pelo nome ou cria (qualquer pessoa da equipe pode). Devolve o id, ou null se falhou. */
export async function clientePorNome(nome: string): Promise<string | null> {
  const limpo = nome.trim();
  if (!limpo) return null;
  const existente = estado.clientes.find((c) => c.name.toLowerCase() === limpo.toLowerCase());
  if (existente?.active) return existente.id;
  try {
    const { cliente } = await api.post<{ cliente: Cliente }>('/api/clientes', { name: limpo });
    definir({ clientes: [...estado.clientes.filter((c) => c.id !== cliente.id), cliente].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) });
    return cliente.id;
  } catch (e) {
    toast.erro(mensagemDeErro(e));
    return null;
  }
}

// ─── Mutações otimistas ─────────────────────────────────────────────────────
function trocarTarefa(t: Tarefa) {
  definir({ tarefas: estado.tarefas.map((x) => (x.id === t.id ? t : x)) });
}

/** Coloca no estado a versão que o servidor devolveu (ex.: depois de mexer no checklist). */
export function aplicarTarefaDoServidor(t: Tarefa) {
  if (estado.tarefas.some((x) => x.id === t.id)) trocarTarefa(t);
  else definir({ tarefas: [t, ...estado.tarefas] });
}

export async function criarTarefa(dados: TarefaEditavel & { title: string }): Promise<Tarefa | null> {
  const eu = estado.eu;
  if (!eu) return null;
  const agora = new Date().toISOString();
  const minPos = estado.tarefas.reduce((m, t) => Math.min(m, t.position), 0);
  const tempId = `tmp-${Math.random().toString(36).slice(2)}`;
  const provisoria: Tarefa = {
    id: tempId,
    seq: 0,
    title: dados.title,
    notes: dados.notes ?? null,
    status: dados.status ?? 'inbox',
    priority: dados.priority ?? 'none',
    start_date: dados.start_date ?? null,
    due_date: dados.due_date ?? null,
    completed_at: dados.status === 'done' ? agora : null,
    is_important: dados.is_important ?? false,
    is_urgent: dados.is_urgent ?? false,
    time_sphere: dados.time_sphere ?? null,
    parent_task_id: null,
    position: dados.position ?? minPos - 1,
    is_focus_today: dados.is_focus_today ?? false,
    assignee_id: dados.assignee_id ?? eu.id,
    client_id: dados.client_id ?? null,
    client_name: estado.clientes.find((c) => c.id === dados.client_id)?.name ?? null,
    created_by: eu.id,
    source: 'painel',
    created_at: agora,
    updated_at: agora,
    checklist_total: 0,
    checklist_done: 0,
    attempts: 0,
    last_attempt: null,
    last_event_at: agora,
    tags: [],
  };
  definir({ tarefas: [provisoria, ...estado.tarefas] });
  mutacoesEmVoo++;
  try {
    const { tarefa } = await api.post<{ tarefa: Tarefa }>('/api/tarefas', dados);
    definir({ tarefas: estado.tarefas.map((x) => (x.id === tempId ? tarefa : x)) });
    const dono = estado.pessoas.find((p) => p.id === tarefa.assignee_id);
    toast.ok(tarefa.assignee_id !== eu.id && dono ? `Tarefa passada para ${dono.name}` : 'Tarefa criada');
    return tarefa;
  } catch (e) {
    definir({ tarefas: estado.tarefas.filter((x) => x.id !== tempId) });
    toast.erro(mensagemDeErro(e));
    return null;
  } finally {
    mutacoesEmVoo--;
  }
}

export async function atualizarTarefa(id: string, patch: TarefaEditavel, { aviso }: { aviso?: string } = {}) {
  const antes = estado.tarefas.find((t) => t.id === id);
  if (!antes || id.startsWith('tmp-')) return;
  const local: Tarefa = { ...antes, ...patch, updated_at: new Date().toISOString() } as Tarefa;
  if (patch.client_id !== undefined) local.client_name = estado.clientes.find((c) => c.id === patch.client_id)?.name ?? null;
  if (patch.status && patch.status !== antes.status) {
    local.completed_at = patch.status === 'done' ? new Date().toISOString() : null;
  }
  trocarTarefa(local);
  mutacoesEmVoo++;
  try {
    const { tarefa } = await api.patch<{ tarefa: Tarefa }>(`/api/tarefas/${id}`, patch);
    trocarTarefa(tarefa);
    if (aviso) toast.ok(aviso);
  } catch (e) {
    const atual = estado.tarefas.find((t) => t.id === id);
    if (atual) trocarTarefa(antes);
    toast.erro(mensagemDeErro(e));
  } finally {
    mutacoesEmVoo--;
  }
}

export async function alternarConclusao(t: Tarefa) {
  const concluir = t.status !== 'done';
  await atualizarTarefa(t.id, { status: concluir ? 'done' : 'todo' }, { aviso: concluir ? 'Tarefa concluída ✓' : 'Tarefa reaberta' });
}

export async function excluirTarefa(id: string) {
  const antes = estado.tarefas;
  definir({ tarefas: antes.filter((t) => t.id !== id && t.parent_task_id !== id) });
  mutacoesEmVoo++;
  try {
    await api.delete(`/api/tarefas/${id}`);
    toast.ok('Tarefa excluída');
  } catch (e) {
    definir({ tarefas: antes });
    toast.erro(mensagemDeErro(e));
  } finally {
    mutacoesEmVoo--;
  }
}

// ─── Utilidades de permissão (o servidor confere de novo) ───────────────────
export function podeExcluir(t: Tarefa, eu: Eu | null) {
  return Boolean(eu && (eu.role === 'ceo' || t.created_by === eu.id));
}

export function nomeDe(id: string | null | undefined, pessoas: Pessoa[]) {
  return pessoas.find((p) => p.id === id)?.name ?? '—';
}
