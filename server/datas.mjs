// Datas sempre no fuso da operação (padrão: Fortaleza). O servidor pode rodar em UTC
// (Docker, VPS, GitHub); "hoje" e "atrasada" têm que ser o dia de quem trabalha na loja.

export const FUSO = process.env.TZ_OPERACAO || 'America/Fortaleza';

const fmtDia = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHora = () =>
  new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtSemana = () => new Intl.DateTimeFormat('en-US', { timeZone: FUSO, weekday: 'short' });

const SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const NOMES_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

/** YYYY-MM-DD no fuso da operação. */
export function hoje(agora = new Date()) {
  return fmtDia().format(agora);
}

/** HH:MM no fuso da operação. */
export function horaAgora(agora = new Date()) {
  return fmtHora().format(agora);
}

/** 0 = domingo … 6 = sábado, no fuso da operação. */
export function diaDaSemana(agora = new Date()) {
  return SEMANA[fmtSemana().format(agora)] ?? 0;
}

export function nomeDiaDaSemana(agora = new Date()) {
  return NOMES_SEMANA[diaDaSemana(agora)];
}

/** Soma dias a uma data YYYY-MM-DD (sem fuso: é só calendário). */
export function somarDias(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Instante (ISO, UTC) em que o dia YYYY-MM-DD começa no fuso da operação. */
export function inicioDoDia(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const palpite = Date.UTC(y, m - 1, d, 0, 0, 0);
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(palpite));
  const v = (t) => Number(partes.find((p) => p.type === t)?.value);
  const comoUtc = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'));
  return new Date(palpite - (comoUtc - palpite)).toISOString();
}

export function dataValida(ymd) {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** dd/mm (e o ano só quando não é o ano corrente). */
export function dataCurta(ymd, agora = new Date()) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return y === hoje(agora).slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${y}`;
}

/**
 * Aceita o que uma pessoa (ou a IA) escreveria para um prazo: "2026-12-10", "10/12",
 * "10/12/2026", "hoje", "amanhã", "depois de amanhã". Devolve YYYY-MM-DD ou null.
 */
export function interpretarData(valor, agora = new Date()) {
  if (valor === null || valor === undefined || valor === '') return null;
  const s = String(valor)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  const base = hoje(agora);
  if (s === 'hoje') return base;
  if (s === 'amanha') return somarDias(base, 1);
  if (s === 'depois de amanha') return somarDias(base, 2);
  if (dataValida(s)) return s;
  const br = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (br) {
    let ano = br[3] ? Number(br[3]) : Number(base.slice(0, 4));
    if (ano < 100) ano += 2000;
    const ymd = `${ano}-${String(br[2]).padStart(2, '0')}-${String(br[1]).padStart(2, '0')}`;
    if (!dataValida(ymd)) return null;
    // "05/01" escrito em dezembro é janeiro do ano que vem
    if (!br[3] && ymd < base && somarDias(ymd, 180) < base) return `${ano + 1}${ymd.slice(4)}`;
    return ymd;
  }
  return null;
}
