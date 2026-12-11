import {
  BarChart3,
  Bot,
  Calendar,
  CalendarDays,
  ClipboardCheck,
  Inbox,
  LayoutGrid,
  List,
  ListChecks,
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
  /** Só o Diretor abre */
  soCeo?: boolean;
}

export const ROTAS: Rota[] = [
  { caminho: '/hoje', titulo: 'Hoje', descricao: 'O que vence hoje e o que está em foco.', icone: Sun },
  { caminho: '/inbox', titulo: 'Caixa de entrada', descricao: 'Tarefas novas, ainda sem triagem.', icone: Inbox },
  { caminho: '/proximos', titulo: 'Próximos 7 dias', descricao: 'O que vence nesta semana.', icone: CalendarDays },
  { caminho: '/todas', titulo: 'Todas', descricao: 'Tudo o que está em aberto.', icone: List },
  { caminho: '/produtividade', titulo: 'Matriz de Eisenhower', descricao: 'Importante × urgente: o que fazer, agendar, delegar ou largar.', icone: Sparkles },
  { caminho: '/triade', titulo: 'Tríade do Tempo', descricao: 'Importante, urgente e circunstancial.', icone: Target },
  { caminho: '/dashboard', titulo: 'Dashboard', descricao: 'Placar da equipe e da semana.', icone: BarChart3 },
  { caminho: '/nico', titulo: 'Nico', descricao: 'Seu assistente: pergunte, crie e atualize tarefas conversando.', icone: Bot },
  { caminho: '/reuniao', titulo: 'Reunião', descricao: 'Pauta por gestor: atrasadas, entregas e combinados.', icone: ClipboardCheck, soCeo: true },
  { caminho: '/equipe', titulo: 'Equipe', descricao: 'Gestores, telefones e acessos.', icone: Users, soCeo: true },
  { caminho: '/ajustes', titulo: 'Ajustes', descricao: 'WhatsApp, lembretes e integrações.', icone: Settings, soCeo: true },
  { caminho: '/perfil', titulo: 'Meu perfil', descricao: 'Seu nome, WhatsApp, senha e Google Agenda.', icone: UserRound },
];

export const rotaDe = (caminho: string) => ROTAS.find((r) => r.caminho === caminho) ?? null;

/** Endereços antigos que viraram uma visão dentro de Tarefas. */
export const ROTAS_ANTIGAS: Record<string, { caminho: string; visao: 'kanban' | 'calendario' }> = {
  '/kanban': { caminho: '/todas', visao: 'kanban' },
  '/calendario': { caminho: '/todas', visao: 'calendario' },
};

/** Item da barra lateral: uma tela, ou um grupo de telas que viram abas dentro da página. */
export interface ItemMenu {
  id: string;
  titulo: string;
  icone: LucideIcon;
  /** Para onde o clique leva */
  destino: string;
  /** Caminhos que deixam o item marcado (as abas do grupo) */
  caminhos: string[];
  soCeo?: boolean;
}

export const MENU: ItemMenu[] = [
  { id: 'dashboard', titulo: 'Dashboard', icone: BarChart3, destino: '/dashboard', caminhos: ['/dashboard'] },
  { id: 'tarefas', titulo: 'Tarefas', icone: ListChecks, destino: '/hoje', caminhos: ['/hoje', '/inbox', '/proximos', '/todas'] },
  { id: 'prioridades', titulo: 'Prioridades', icone: Target, destino: '/produtividade', caminhos: ['/produtividade', '/triade'] },
  { id: 'nico', titulo: 'Nico', icone: Bot, destino: '/nico', caminhos: ['/nico'] },
  { id: 'reuniao', titulo: 'Reunião', icone: ClipboardCheck, destino: '/reuniao', caminhos: ['/reuniao'], soCeo: true },
  { id: 'equipe', titulo: 'Equipe', icone: Users, destino: '/equipe', caminhos: ['/equipe'], soCeo: true },
  { id: 'ajustes', titulo: 'Ajustes', icone: Settings, destino: '/ajustes', caminhos: ['/ajustes'], soCeo: true },
];

export const grupoDe = (caminho: string) => MENU.find((m) => m.caminhos.length > 1 && m.caminhos.includes(caminho)) ?? null;

/** Ícones das visões de Tarefas */
export const ICONES_VISAO = { lista: List, kanban: LayoutGrid, calendario: Calendar };
