// Redefine a senha de alguém direto no banco (para quando o CEO esquece a dele).
// Uso:  npm run redefinir-senha -- email@empresa.com
// Gera uma senha provisória, mostra uma vez na tela e derruba as sessões abertas da pessoa.
import '../server/env.mjs';
import crypto from 'node:crypto';
import { db, agoraIso } from '../server/db.mjs';
import { hashSenha, derrubarSessoes } from '../server/auth.mjs';

const email = (process.argv[2] ?? '').trim().toLowerCase();

if (!email) {
  const pessoas = db.prepare('SELECT name, email, role, active FROM users ORDER BY role, name').all();
  console.log('\nUso: npm run redefinir-senha -- email@empresa.com\n');
  if (!pessoas.length) {
    console.log('Ainda não há ninguém cadastrado. Abra o painel para criar a conta do CEO.\n');
  } else {
    console.log('Pessoas cadastradas:');
    for (const p of pessoas) console.log(`  ${p.role === 'ceo' ? 'CEO   ' : 'Gestor'}  ${p.email}  (${p.name})${p.active ? '' : '  [desativada]'}`);
    console.log('');
  }
  process.exit(1);
}

const pessoa = db.prepare('SELECT id, name, email FROM users WHERE email = ? COLLATE NOCASE').get(email);
if (!pessoa) {
  console.error(`\nNinguém com o e-mail ${email}. Rode sem e-mail para ver a lista.\n`);
  process.exit(1);
}

// Provisória legível: sem 0/O/1/l/I, sempre com letra e número
const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const numeros = '23456789';
const todos = letras + numeros;
const sortear = (conjunto) => conjunto[crypto.randomInt(conjunto.length)];
const partes = [sortear(letras), sortear(numeros), ...Array.from({ length: 10 }, () => sortear(todos))];
for (let i = partes.length - 1; i > 0; i--) {
  const j = crypto.randomInt(i + 1);
  [partes[i], partes[j]] = [partes[j], partes[i]];
}
const senha = partes.join('');

db.prepare('UPDATE users SET password_hash = ?, active = 1, updated_at = ? WHERE id = ?').run(hashSenha(senha), agoraIso(), pessoa.id);
derrubarSessoes(pessoa.id);

console.log(`\nSenha de ${pessoa.name} (${pessoa.email}) redefinida.`);
console.log(`Senha provisória: ${senha}`);
console.log('Entre com ela e troque em "Meu perfil". Ela não aparece de novo.\n');
