/** waiting = aguardando o cliente: aberta, mas sem cobrança de atraso */
export type Status = 'inbox' | 'todo' | 'in_progress' | 'waiting' | 'done';

/** Cliente / loja da demanda */
export interface Cliente {
  id: string;
  name: string;
  active: boolean;
  /** Gestores que cuidam do cliente (o Diretor marca na aba Clientes) */
  gestores: string[];
  /** Restaurante do Nico (plataforma de lojas) de onde vem o financeiro */
  nico: { id: string; nome: string } | null;
}
export type Prioridade = 'none' | 'low' | 'medium' | 'high' | 'urgent';
export type Esfera = 'importante' | 'urgente' | 'circunstancial';
export type Papel = 'ceo' | 'gestor';
export type Cargo = 'desenvolvedor';

/** Como o papel aparece na tela: Diretor, Desenvolvedor (acesso de Diretor) ou Gestor */
export function nomeDoPapel(p: { role: Papel; cargo?: Cargo | null }): string {
  if (p.role !== 'ceo') return 'Gestor';
  return p.cargo === 'desenvolvedor' ? 'Desenvolvedor' : 'Diretor';
}

export interface Etiqueta {
  id: string;
  name: string;
  color: string;
}

export interface Tarefa {
  id: string;
  seq: number;
  title: string;
  notes: string | null;
  status: Status;
  priority: Prioridade;
  start_date: string | null;
  due_date: string | null;
  completed_at: string | null;
  is_important: boolean;
  is_urgent: boolean;
  time_sphere: Esfera | null;
  parent_task_id: string | null;
  position: number;
  is_focus_today: boolean;
  assignee_id: string;
  client_id: string | null;
  client_name: string | null;
  created_by: string;
  source: 'painel' | 'whatsapp';
  created_at: string;
  updated_at: string;
  checklist_total: number;
  checklist_done: number;
  attempts: number;
  last_attempt: 'ok' | 'fail' | null;
  last_event_at: string | null;
  tags: Etiqueta[];
}

/** Campos que o painel pode mandar ao criar ou editar. */
export type TarefaEditavel = Partial<
  Pick<
    Tarefa,
    | 'title'
    | 'notes'
    | 'status'
    | 'priority'
    | 'start_date'
    | 'due_date'
    | 'is_important'
    | 'is_urgent'
    | 'time_sphere'
    | 'position'
    | 'is_focus_today'
    | 'assignee_id'
    | 'client_id'
  >
>;

export interface Pessoa {
  id: string;
  name: string;
  role: Papel;
  /** Nome do cargo na tela quando não é "Diretor" (mesmo acesso do Diretor) */
  cargo?: Cargo | null;
  active: boolean;
  email?: string;
  phone?: string | null;
  created_at?: string;
  /** Conectou o Google Agenda (só aparece para o Diretor e para a própria pessoa) */
  google?: boolean;
  /** Versão da foto de perfil (muda quando a foto muda), ou null sem foto */
  foto?: string | null;
}

export interface Eu {
  id: string;
  name: string;
  email: string;
  role: Papel;
  phone: string | null;
}

export interface ItemChecklist {
  id: string;
  task_id: string;
  title: string;
  is_done: boolean;
  position: number;
  created_at: string;
}

export interface Andamento {
  id: string;
  kind: 'created' | 'comment' | 'attempt' | 'status' | 'assigned' | 'due_changed';
  outcome: 'ok' | 'fail' | null;
  body: string | null;
  meta: Record<string, string | null> | null;
  source: 'painel' | 'whatsapp';
  created_at: string;
  author_id: string | null;
  author_name: string | null;
}

export interface Lembretes {
  avisar_nova_tarefa: boolean;
  avisar_ceo_conclusao: boolean;
  avisar_ceo_tentativa_falha: boolean;
  manha_ativo: boolean;
  manha_hora: string;
  fim_dia_ativo: boolean;
  fim_dia_hora: string;
  dias: number[];
  semanal_ativo: boolean;
  semanal_dia: number;
  semanal_hora: string;
  grupo: string;
}

export interface TokenApi {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  created_by_name: string | null;
}

/** Turno da visita presencial */
export type Turno = 'manha' | 'tarde' | 'noite';
export type Repeticao = 'semanal' | 'quinzenal' | 'mensal';
/** planned = agendada, done = feita, missed = não aconteceu */
export type SituacaoVisita = 'planned' | 'done' | 'missed';

export interface Visita {
  id: string;
  user_id: string;
  client_id: string | null;
  client_name: string | null;
  day: string;
  shift: Turno;
  notes: string | null;
  status: SituacaoVisita;
  series_id: string | null;
  serie: { rule: Repeticao; end_date: string | null } | null;
  created_by: string;
  updated_at: string;
}

/** Uma linha da tela Atividade (o que alguém fez numa tarefa ou visita) */
export interface ItemAtividade {
  id: string;
  created_at: string;
  author_id: string | null;
  author_name: string | null;
  entity: 'task' | 'visit';
  kind: string;
  source: 'painel' | 'whatsapp';
  task_id: string | null;
  visit_id: string | null;
  texto: string;
}
