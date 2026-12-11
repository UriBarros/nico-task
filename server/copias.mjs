// Cópia de segurança diária do banco.
// Uma cópia por dia (nico-task-AAAA-MM-DD.sqlite) na pasta NICO_BACKUP_DIR, guardando as últimas
// NICO_BACKUP_MANTER (padrão 14). Junto vai a chave que abre os tokens cifrados (WhatsApp, Google):
// sem ela, uma cópia restaurada perde as conexões.
//
// Restaurar: pare o app, copie a cópia escolhida para <dados>/nico-task.sqlite (apague o -wal e o -shm
// que estiverem lá) e, se a chave tiver sumido, copie chave.secret.key para <dados>/.secret.key.
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR, EM_MEMORIA } from './db.mjs';
import { hoje } from './datas.mjs';

const PREFIXO = 'nico-task-';
const pastaPadrao = () => path.resolve(process.env.NICO_BACKUP_DIR || path.join(DATA_DIR, 'copias'));
const manterPadrao = () => Math.max(1, Number(process.env.NICO_BACKUP_MANTER) || 14);

/** Faz a cópia de hoje, se ainda não existe. Devolve o caminho da cópia, ou null se já havia. */
export function fazerCopia({ pasta = pastaPadrao(), manter = manterPadrao(), agora = new Date() } = {}) {
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const destino = path.join(pasta, `${PREFIXO}${hoje(agora)}.sqlite`);
  if (fs.existsSync(destino)) return null;

  // VACUUM INTO grava uma cópia consistente mesmo com o app em uso. Primeiro num nome provisório:
  // se cair no meio, não fica uma cópia pela metade com cara de pronta.
  const provisorio = `${destino}.parcial`;
  fs.rmSync(provisorio, { force: true });
  db.exec(`VACUUM INTO '${provisorio.replace(/'/g, "''")}'`);
  fs.renameSync(provisorio, destino);
  fs.chmodSync(destino, 0o600);

  const chave = path.join(DATA_DIR, '.secret.key');
  if (fs.existsSync(chave)) {
    fs.copyFileSync(chave, path.join(pasta, 'chave.secret.key'));
    fs.chmodSync(path.join(pasta, 'chave.secret.key'), 0o600);
  }

  // Mantém só as mais recentes (o nome com a data já ordena)
  const copias = fs
    .readdirSync(pasta)
    .filter((f) => f.startsWith(PREFIXO) && f.endsWith('.sqlite'))
    .sort();
  for (const velha of copias.slice(0, Math.max(0, copias.length - manter))) fs.rmSync(path.join(pasta, velha), { force: true });

  return destino;
}

/** Confere de hora em hora (e logo após subir) se a cópia do dia já foi feita. */
export function iniciarCopias() {
  if (EM_MEMORIA) return () => {};
  const rodar = () => {
    try {
      const feita = fazerCopia();
      if (feita) console.log(`[copia] banco salvo em ${feita}`);
    } catch (e) {
      console.warn('[copia] falhou:', e?.message || e);
    }
  };
  const primeira = setTimeout(rodar, 60 * 1000);
  const timer = setInterval(rodar, 60 * 60 * 1000);
  primeira.unref();
  timer.unref();
  return () => {
    clearTimeout(primeira);
    clearInterval(timer);
  };
}
