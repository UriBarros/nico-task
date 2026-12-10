// Segredos guardados no banco (token do WhatsApp) ficam cifrados com AES-256-GCM.
// A chave mora em data/.secret.key (criada na primeira vez, só o dono lê), fora do banco:
// uma cópia do .sqlite sozinha não entrega o token. Mesmo formato do ZapFlow (enc:v1:...).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, EM_MEMORIA } from './db.mjs';

const ARQUIVO_CHAVE = path.join(DATA_DIR, '.secret.key');
let chaveEmMemoria = null;

function chaveMestra() {
  if (chaveEmMemoria) return chaveEmMemoria;
  if (EM_MEMORIA) {
    // Testes: banco em memória, chave também (não escreve nada no disco)
    chaveEmMemoria = crypto.randomBytes(32);
    return chaveEmMemoria;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(ARQUIVO_CHAVE)) {
    const hex = fs.readFileSync(ARQUIVO_CHAVE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      chaveEmMemoria = Buffer.from(hex, 'hex');
      return chaveEmMemoria;
    }
  }
  const nova = crypto.randomBytes(32);
  fs.writeFileSync(ARQUIVO_CHAVE, nova.toString('hex'), { mode: 0o600 });
  chaveEmMemoria = nova;
  return nova;
}

export function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chaveMestra(), iv, { authTagLength: 16 });
  const corpo = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return `enc:v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${corpo.toString('base64')}`;
}

/** Devolve '' se não der para decifrar (chave trocada, valor corrompido). */
export function decifrar(valor) {
  if (!valor || typeof valor !== 'string' || !valor.startsWith('enc:v1:')) return '';
  const p = valor.split(':');
  if (p.length !== 5) return '';
  try {
    const iv = Buffer.from(p[2], 'base64');
    const tag = Buffer.from(p[3], 'base64');
    if (iv.length !== 12 || tag.length !== 16) return '';
    const d = crypto.createDecipheriv('aes-256-gcm', chaveMestra(), iv, { authTagLength: 16 });
    d.setAuthTag(tag);
    return Buffer.concat([d.update(Buffer.from(p[4], 'base64')), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** "••••abcd": o suficiente para reconhecer qual token está salvo, sem revelá-lo. */
export function mascarar(segredo) {
  const s = String(segredo || '');
  if (!s) return '';
  return s.length <= 4 ? '••••' : `••••${s.slice(-4)}`;
}
