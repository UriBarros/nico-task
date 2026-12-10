import {
  BarChart3,
  Calendar,
  CalendarDays,
  Inbox,
  LayoutGrid,
  List,
  Settings,
  Sparkles,
  Sun,
  Target,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface Rota {
  caminho: string;
  titulo: string;
  descricao: string;
  icone: LucideIcon;
  /** Some no menu para quem não é CEO */
  soCeo?: boolean;
  /** Aparece no menu principal */
  menu?: boolean;
}

export const ROTAS: Rota[] = [
  { caminho: '/hoje', titulo: 'Hoje', descricao: 'O que vence hoje e o que está em foco.', icone: Sun, menu: true },
  { caminho: '/inbox', titulo: 'Caixa de entrada', descricao: 'Tarefas novas, ainda sem triagem.', icone: Inbox, menu: true },
  { caminho: '/proximos', titulo: 'Próximos 7 dias', descricao: 'O que vence nesta semana.', icone: CalendarDays, menu: true },
  { caminho: '/todas', titulo: 'Todas as tarefas', descricao: 'Tudo o que está em aberto.', icone: List, menu: true },
  { caminho: '/kanban', titulo: 'Kanban', descricao: 'Arraste entre as colunas para mudar o status.', icone: LayoutGrid, menu: true },
  { caminho: '/calendario', titulo: 'Calendário', descricao: 'Tarefas pelo prazo, mês a mês.', icone: Calendar, menu: true },
  { caminho: '/produtividade', titulo: 'Produtividade', descricao: 'Matriz de Eisenhower: importante × urgente.', icone: Sparkles, menu: true },
  { caminho: '/triade', titulo: 'Tríade do Tempo', descricao: 'Importante, urgente e circunstancial.', icone: Target, menu: true },
  { caminho: '/dashboard', titulo: 'Dashboard', descricao: 'Placar da equipe e da semana.', icone: BarChart3, menu: true },
  { caminho: '/equipe', titulo: 'Equipe', descricao: 'Gestores, telefones e acessos.', icone: Users, soCeo: true },
  { caminho: '/ajustes', titulo: 'Ajustes', descricao: 'WhatsApp, lembretes e integração com o n8n.', icone: Settings, soCeo: true },
  { caminho: '/perfil', titulo: 'Meu perfil', descricao: 'Seu nome, WhatsApp e senha.', icone: UserRound },
];

export const rotaDe = (caminho: string) => ROTAS.find((r) => r.caminho === caminho) ?? null;
