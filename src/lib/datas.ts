// Datas no fuso da operação (vem do servidor em /api/estado; padrão Fortaleza).
let fuso = 'America/Fortaleza';
export function definirFuso(f: string) {
  if (f) fuso = f;
}

export function hoje(agora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

export function somarDias(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Dia (YYYY-MM-DD, no fuso) de um instante ISO. */
export function diaDe(iso: string): string {
  return hoje(new Date(iso));
}

export function diferencaDias(de: string, ate: string): number {
  const a = Date.UTC(+de.slice(0, 4), +de.slice(5, 7) - 1, +de.slice(8, 10));
  const b = Date.UTC(+ate.slice(0, 4), +ate.slice(5, 7) - 1, +ate.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MESES_LONGOS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
export const SEMANA_CURTA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const SEMANA_LONGA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export function diaDaSemana(ymd: string): number {
  return new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10))).getUTCDay();
}

/** "Hoje", "Amanhã", "Ontem", "sex, 12 dez" … */
export function rotuloData(ymd: string | null): string {
  if (!ymd) return 'Sem data';
  const base = hoje();
  const dif = diferencaDias(base, ymd);
  if (dif === 0) return 'Hoje';
  if (dif === 1) return 'Amanhã';
  if (dif === -1) return 'Ontem';
  const [y, m, d] = ymd.split('-');
  const ano = y === base.slice(0, 4) ? '' : ` ${y}`;
  if (dif > 1 && dif < 7) return `${SEMANA_LONGA[diaDaSemana(ymd)]}, ${Number(d)} ${MESES[Number(m) - 1]}`;
  return `${Number(d)} ${MESES[Number(m) - 1]}${ano}`;
}

export function dataCurta(ymd: string | null): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return y === hoje().slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${y}`;
}

/** "há 5 min", "há 3 h", "ontem 14:20", "12/12 09:10" */
export function quandoFoi(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (ms < 60_000) return 'agora';
  if (ms < 3_600_000) return `há ${Math.floor(ms / 60_000)} min`;
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const dia = diaDe(iso);
  const base = hoje();
  if (dia === base) return `hoje ${hora}`;
  if (dia === somarDias(base, -1)) return `ontem ${hora}`;
  return `${dataCurta(dia)} ${hora}`;
}

export function dataLonga(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${SEMANA_LONGA[diaDaSemana(ymd)]}, ${Number(d)} de ${MESES_LONGOS[Number(m) - 1].toLowerCase()}`;
}

/** "14:05" de um instante ISO, no fuso da operação. */
export function horaDe(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}
