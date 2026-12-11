import { Check, ListChecks, MessageCircle, PhoneOff, PhoneCall, Tag } from 'lucide-react';
import type { Pessoa, Tarefa, Eu } from '../types';
import { alternarConclusao } from '../lib/store';
import { abrirTarefa } from '../lib/ui';
import { Avatar, ChipAguardando, ChipCliente, ChipData, ChipPrioridade } from './Kit';
import { primeiroNome } from '../lib/rotulos';

export function CheckConclusao({ t }: { t: Tarefa }) {
  const feita = t.status === 'done';
  return (
    <button
      type="button"
      className={`check-circulo ${feita ? 'feita' : ''} prio-borda-${t.priority}`}
      aria-label={feita ? 'Reabrir tarefa' : 'Concluir tarefa'}
      aria-pressed={feita}
      onClick={(e) => {
        e.stopPropagation();
        void alternarConclusao(t);
      }}
    >
      {feita && <Check size={12} strokeWidth={3} />}
    </button>
  );
}

/** Selo da última tentativa: "conseguiu falar" ou "não conseguiu" (com quantas tentativas). */
export function ChipTentativa({ t }: { t: Tarefa }) {
  if (!t.last_attempt) return null;
  const ok = t.last_attempt === 'ok';
  return (
    <span className={`chip ${ok ? 'chip-ok' : 'chip-falha'}`} title={`${t.attempts} tentativa(s) registrada(s)`}>
      {ok ? <PhoneCall size={12} /> : <PhoneOff size={12} />}
      {ok ? 'Conseguiu falar' : 'Não conseguiu'}
      {t.attempts > 1 && <span className="chip-num">×{t.attempts}</span>}
    </span>
  );
}

export function TaskRow({ t, eu, pessoas }: { t: Tarefa; eu: Eu; pessoas: Pessoa[] }) {
  const feita = t.status === 'done';
  const responsavel = pessoas.find((p) => p.id === t.assignee_id);
  const criador = pessoas.find((p) => p.id === t.created_by);
  const pendente = t.id.startsWith('tmp-');
  return (
    <div
      className={`task-row ${feita ? 'feita' : ''} ${pendente ? 'pendente' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => !pendente && abrirTarefa(t.id)}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && !pendente) {
          e.preventDefault();
          abrirTarefa(t.id);
        }
      }}
    >
      <CheckConclusao t={t} />
      <div className="task-row-corpo">
        <div className="task-row-titulo">
          <span className="task-titulo">{t.title}</span>
          {t.source === 'whatsapp' && (
            <span className="selo-whats" title="Criada pelo WhatsApp">
              <MessageCircle size={12} />
            </span>
          )}
        </div>
        <div className="task-row-meta">
          {t.seq > 0 && <span className="task-seq">#{t.seq}</span>}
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
          {t.tags.length > 0 && (
            <span className="chip chip-quieto" title={t.tags.map((g) => g.name).join(', ')}>
              <Tag size={12} />
              {t.tags.length === 1 ? t.tags[0].name : t.tags.length}
            </span>
          )}
          {eu.role !== 'ceo' && criador && criador.id !== eu.id && (
            <span className="task-de">de {primeiroNome(criador.name)}</span>
          )}
        </div>
      </div>
      {eu.role === 'ceo' && responsavel && (
        <div className="task-row-dono" title={`Responsável: ${responsavel.name}`}>
          <Avatar id={responsavel.id} nome={responsavel.name} />
          <span className="task-dono-nome">{primeiroNome(responsavel.name)}</span>
        </div>
      )}
    </div>
  );
}
