import type { Esfera, Prioridade, Status } from '../types';

export const PRIORITY_LABELS: Record<Prioridade, string> = {
  none: 'Sem prioridade',
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
};

export const STATUS_LABELS: Record<Status, string> = {
  inbox: 'Caixa de entrada',
  todo: 'A fazer',
  in_progress: 'Em andamento',
  waiting: 'Aguardando cliente',
  done: 'Concluído',
};

export const SPHERE_LABELS: Record<Esfera, string> = {
  importante: 'Importante',
  urgente: 'Urgente',
  circunstancial: 'Circunstancial',
};

export const SPHERE_DESCRICOES: Record<Esfera, string> = {
  importante: 'Leva às suas metas. Planeje e faça antes que vire urgência.',
  urgente: 'Prazo estourando ou alguém cobrando. Resolva logo ou delegue.',
  circunstancial: 'Ruído e distração do dia. Corte, adie ou faça rápido.',
};

export const PRIORIDADES: Prioridade[] = ['urgent', 'high', 'medium', 'low', 'none'];
export const STATUS_ORDEM: Status[] = ['inbox', 'todo', 'in_progress', 'waiting', 'done'];
export const ESFERAS: Esfera[] = ['importante', 'urgente', 'circunstancial'];

/** Peso para ordenar por prioridade (maior primeiro). */
export const PESO_PRIORIDADE: Record<Prioridade, number> = { urgent: 4, high: 3, medium: 2, low: 1, none: 0 };

export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  return ((partes[0][0] || '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

export const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] || nome;

export function telefoneBonito(t: string | null | undefined): string {
  if (!t) return '';
  const d = t.replace(/\D/g, '');
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${d}`;
}
