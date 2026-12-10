// Desenvolvimento: sobe o servidor (com recarga ao salvar) e o Vite juntos.
// Painel: http://localhost:5176  ·  API: http://127.0.0.1:4190
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = path.join(raiz, 'node_modules', 'vite', 'bin', 'vite.js');

// A API tem porta própria no dev (o painel é sempre a 5176 do Vite). Um PORT herdado do
// terminal ou de outra ferramenta não pode jogar a API em cima do Vite.
const env = { ...process.env, PORT: process.env.NICO_API_PORT || '4190' };

const processos = [
  spawn(process.execPath, ['--watch-path=server', 'server/index.mjs'], { cwd: raiz, stdio: 'inherit', env }),
  spawn(process.execPath, [vite], { cwd: raiz, stdio: 'inherit', env }),
];

let saindo = false;
function encerrar(codigo = 0) {
  if (saindo) return;
  saindo = true;
  for (const p of processos) if (p.exitCode === null) p.kill();
  process.exit(codigo);
}

for (const p of processos) p.on('exit', (codigo) => encerrar(codigo ?? 0));
process.on('SIGINT', () => encerrar(0));
process.on('SIGTERM', () => encerrar(0));
