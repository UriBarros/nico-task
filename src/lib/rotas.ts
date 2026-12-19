import {
  BarChart3,
  Calendar,
  ClipboardCheck,
  History,
  LayoutGrid,
  List,
  ListChecks,
  MapPin,
  Settings,
  Store,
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
  { caminho: '/tarefas', titulo: 'Tarefas', descricao: 'Tudo o que está em aberto, separado por prazo.', icone: ListChecks },
  { caminho: '/visitas', titulo: 'Agenda de visitas', descricao: 'Visitas presenciais de cada gestor, por dia e turno.', icone: MapPin },
  { caminho: '/clientes', titulo: 'Clientes', descricao: 'Faturamento, líquido, repasse e cancelamentos de cada cliente, direto do Nico.', icone: Store },
  { caminho: '/dashboard', titulo: 'Dashboard', descricao: 'O que pede atenção e como está a equipe.', icone: BarChart3 },
  { caminho: '/reuniao', titulo: 'Pauta da reunião', descricao: 'O que falar com cada gestor. Não marca reunião nem manda para a agenda.', icone: ClipboardCheck, soCeo: true },
  { caminho: '/atividade', titulo: 'Atividade', descricao: 'O que cada pessoa fez em tarefas e visitas.', icone: History, soCeo: true },
  { caminho: '/equipe', titulo: 'Equipe', descricao: 'Gestores, telefones e acessos.', icone: Users, soCeo: true },
  { caminho: '/ajustes', titulo: 'Ajustes', descricao: 'WhatsApp, lembretes e integrações.', icone: Settings, soCeo: true },
  { caminho: '/perfil', titulo: 'Meu perfil', descricao: 'Seu nome, WhatsApp, senha e Google Agenda.', icone: UserRound },
];

export const rotaDe = (caminho: string) => ROTAS.find((r) => r.caminho === caminho) ?? null;

/** Endereços antigos (abas de Tarefas, Prioridades, Kanban e Calendário soltos): levam para Tarefas. */
export const ROTAS_ANTIGAS: Record<string, { caminho: string; visao?: 'kanban' | 'calendario' }> = {
  '/hoje': { caminho: '/tarefas' },
  '/inbox': { caminho: '/tarefas' },
  '/proximos': { caminho: '/tarefas' },
  '/todas': { caminho: '/tarefas' },
  '/produtividade': { caminho: '/tarefas' },
  '/triade': { caminho: '/tarefas' },
  '/kanban': { caminho: '/tarefas', visao: 'kanban' },
  '/calendario': { caminho: '/tarefas', visao: 'calendario' },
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
  { id: 'tarefas', titulo: 'Tarefas', icone: ListChecks, destino: '/tarefas', caminhos: ['/tarefas'] },
  { id: 'visitas', titulo: 'Visitas', icone: MapPin, destino: '/visitas', caminhos: ['/visitas'] },
  { id: 'clientes', titulo: 'Clientes', icone: Store, destino: '/clientes', caminhos: ['/clientes'] },
  { id: 'reuniao', titulo: 'Pauta da reunião', icone: ClipboardCheck, destino: '/reuniao', caminhos: ['/reuniao'], soCeo: true },
  { id: 'atividade', titulo: 'Atividade', icone: History, destino: '/atividade', caminhos: ['/atividade'], soCeo: true },
  { id: 'equipe', titulo: 'Equipe', icone: Users, destino: '/equipe', caminhos: ['/equipe'], soCeo: true },
  { id: 'ajustes', titulo: 'Ajustes', icone: Settings, destino: '/ajustes', caminhos: ['/ajustes'], soCeo: true },
];


/** Ícones das visões de Tarefas */
export const ICONES_VISAO = { lista: List, kanban: LayoutGrid, calendario: Calendar };
