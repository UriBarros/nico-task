// Carrega o .env da raiz antes de qualquer outro módulo ler process.env.
// (importado primeiro em server/index.mjs; variável já definida no ambiente vence o arquivo)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arquivo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (process.env.NODE_ENV !== 'test' && fs.existsSync(arquivo)) {
  try {
    process.loadEnvFile(arquivo);
  } catch (e) {
    console.warn(`[env] não consegui ler o .env: ${e?.message || e}`);
  }
}
