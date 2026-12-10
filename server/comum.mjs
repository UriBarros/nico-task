import { EventEmitter } from 'node:events';

/** Erro com status HTTP: as rotas devolvem { error: message } com esse status. */
export class ErroHttp extends Error {
  constructor(status, mensagem, extra = undefined) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

/**
 * Avisos internos do domínio (tarefa criada, concluída, andamento registrado…).
 * Quem manda WhatsApp escuta aqui; as rotas não precisam saber que ele existe.
 */
export const eventos = new EventEmitter();
eventos.setMaxListeners(20);

// ─── Telefones ──────────────────────────────────────────────────────────────

/** Só dígitos, com 55 na frente quando vier no formato nacional (DDD + número). */
export function normalizarTelefone(valor) {
  if (valor === null || valor === undefined) return null;
  let d = String(valor).split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

/**
 * O WhatsApp entrega número brasileiro de celular às vezes sem o 9 depois do DDD
 * (5585 8888-7777 em vez de 5585 9 8888-7777). As duas formas são a mesma pessoa.
 */
export function variantesTelefone(valor) {
  const d = normalizarTelefone(valor);
  if (!d) return [];
  const out = new Set([d]);
  if (d.startsWith('55')) {
    if (d.length === 13 && d[4] === '9') out.add(d.slice(0, 4) + d.slice(5));
    if (d.length === 12 && /[6-9]/.test(d[4])) out.add(`${d.slice(0, 4)}9${d.slice(4)}`);
  }
  return [...out];
}

// ─── Texto ──────────────────────────────────────────────────────────────────
export function semAcento(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function textoLimpo(valor, max) {
  if (valor === null || valor === undefined) return null;
  const s = String(valor).replace(/\u0000/g, '').trim();
  return s ? s.slice(0, max) : null;
}
