import type { DragEvent } from 'react';
import { ListChecks, MessageCircle } from 'lucide-react';
import type { Pessoa, Tarefa } from '../types';
import { abrirTarefa } from '../lib/ui';
import { Avatar, ChipAguardando, ChipCliente, ChipData, ChipPrioridade } from './Kit';
import { CheckConclusao, ChipTentativa } from './TaskRow';

export const TIPO_ARRASTE = 'application/x-nico-tarefa';

export function iniciarArraste(e: DragEvent, id: string) {
  e.dataTransfer.setData(TIPO_ARRASTE, id);
  e.dataTransfer.setData('text/plain', id);
  e.dataTransfer.effectAllowed = 'move';
}

export function idArrastado(e: DragEvent): string | null {
  return e.dataTransfer.getData(TIPO_ARRASTE) || e.dataTransfer.getData('text/plain') || null;
}

/** Cartão compacto e arrastável (Kanban, Tríade, Matriz). */
export function CartaoTarefa({
  t,
  pessoas,
  mostrarDono,
  aoArrastarSobre,
}: {
  t: Tarefa;
  pessoas: Pessoa[];
  mostrarDono: boolean;
  aoArrastarSobre?: (e: DragEvent) => void;
}) {
  const dono = pessoas.find((p) => p.id === t.assignee_id);
  return (
    <article
      className={`cartao-tarefa ${t.status === 'done' ? 'feita' : ''}`}
      draggable={!t.id.startsWith('tmp-')}
      onDragStart={(e) => iniciarArraste(e, t.id)}
      onDragOver={aoArrastarSobre}
      onClick={() => abrirTarefa(t.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') abrirTarefa(t.id);
      }}
      tabIndex={0}
      aria-label={t.title}
    >
      <div className="cartao-topo">
        <CheckConclusao t={t} />
        <span className="cartao-titulo">{t.title}</span>
      </div>
      <div className="cartao-meta">
        <ChipCliente nome={t.client_name} />
        <ChipAguardando t={t} />
        <ChipPrioridade p={t.priority} />
        <ChipData t={t} />
        <ChipTentativa t={t} />
        {t.checklist_total > 0 && (
          <span className="chip chip-quieto">
            <ListChecks size={12} />
            {t.checklist_done}/{t.checklist_total}
          </span>
        )}
        {t.source === 'whatsapp' && (
          <span className="selo-whats" title="Criada pelo WhatsApp">
            <MessageCircle size={12} />
          </span>
        )}
        <span className="cartao-fim">
          {t.seq > 0 && <span className="task-seq">#{t.seq}</span>}
          {mostrarDono && dono && <Avatar id={dono.id} nome={dono.name} />}
        </span>
      </div>
    </article>
  );
}
