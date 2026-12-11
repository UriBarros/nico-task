// Foto de perfil: cada pessoa envia a sua (o navegador já recorta e reduz para 320×320).
// O servidor não confia no tipo declarado: confere a assinatura do arquivo e só aceita JPEG, PNG ou WebP.
import { db, agoraIso } from './db.mjs';
import { ErroHttp } from './comum.mjs';

export const FOTO_MAX_BYTES = 140 * 1024; // em base64 cabe no limite de 200 KB do JSON

function tipoPelaAssinatura(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Recebe "data:image/...;base64,..." e grava. */
export function salvarFoto(userId, dataUrl) {
  const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new ErroHttp(400, 'Envie uma imagem (JPG, PNG ou WebP).');
  const bytes = Buffer.from(m[1], 'base64');
  if (!bytes.length) throw new ErroHttp(400, 'Imagem vazia.');
  if (bytes.length > FOTO_MAX_BYTES) throw new ErroHttp(413, 'A foto ficou grande demais. Tente outra imagem.');
  const mime = tipoPelaAssinatura(bytes);
  if (!mime) throw new ErroHttp(400, 'Formato não aceito. Use JPG, PNG ou WebP.');
  db.prepare(
    `INSERT INTO user_photos (user_id, image, mime, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET image = excluded.image, mime = excluded.mime, updated_at = excluded.updated_at`,
  ).run(userId, bytes, mime, agoraIso());
}

export function apagarFoto(userId) {
  db.prepare('DELETE FROM user_photos WHERE user_id = ?').run(userId);
}

export function fotoDe(userId) {
  return db.prepare('SELECT image, mime, updated_at FROM user_photos WHERE user_id = ?').get(userId) || null;
}

/** id → versão (para o endereço da foto mudar quando ela muda e o navegador não mostrar a antiga). */
export function versoesDasFotos() {
  const out = new Map();
  for (const r of db.prepare('SELECT user_id, updated_at FROM user_photos').all()) out.set(r.user_id, String(Date.parse(r.updated_at)));
  return out;
}
