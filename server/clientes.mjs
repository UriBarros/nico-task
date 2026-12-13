// Clientes / lojas: cada demanda pode ser de um cliente (ex.: Mahalo, Grupo Holy).
// Qualquer pessoa da equipe cria um cliente novo ao digitar; o Diretor renomeia e desativa.
import { db, agoraIso, novoId, emTransacao } from './db.mjs';
import { ErroHttp, textoLimpo } from './comum.mjs';

const publico = (r) => ({ id: r.id, name: r.name, active: Boolean(r.active) });

// Nomes que são opção de filtro, não cliente ("todos os clientes", "sem cliente"...).
// A assistente às vezes manda esses nomes como se fossem um cliente: nunca viram cadastro.
const chaveDoNome = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s_-]+/g, ' ');
const RESERVADOS = new Set([
  'todos', 'todas', 'tudo', 'geral', 'nenhum', 'nenhuma',
  'todos os clientes', 'todos clientes', 'todas as lojas', 'todas lojas',
  'sem cliente', 'sem loja', 'nenhum cliente', 'nenhuma loja',
]);
export const ehNomeReservado = (nome) => RESERVADOS.has(chaveDoNome(nome));

/** Desativa cliente com nome de filtro que já tenha entrado no banco e solta as demandas dele. */
export function limparClientesReservados() {
  const ruins = db.prepare('SELECT id, name FROM clients WHERE active = 1').all().filter((r) => ehNomeReservado(r.name));
  if (!ruins.length) return 0;
  emTransacao(() => {
    for (const r of ruins) {
      db.prepare('UPDATE tasks SET client_id = NULL WHERE client_id = ?').run(r.id);
      db.prepare('UPDATE clients SET active = 0 WHERE id = ?').run(r.id);
    }
  });
  return ruins.length;
}

export function listarClientes() {
  return db.prepare('SELECT * FROM clients ORDER BY active DESC, name COLLATE NOCASE').all().map(publico);
}

export function buscarCliente(id) {
  const r = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  return r ? publico(r) : null;
}

/** Acha pelo nome (sem diferenciar maiúsculas) ou cria. Reativa se estava desativado. */
export function clientePorNome(nome) {
  const limpo = textoLimpo(nome, 80);
  if (!limpo) throw new ErroHttp(400, 'Informe o nome do cliente.');
  if (ehNomeReservado(limpo)) throw new ErroHttp(400, `"${limpo}" não é nome de cliente.`);
  return emTransacao(() => {
    const existe = db.prepare('SELECT * FROM clients WHERE name = ?').get(limpo);
    if (existe) {
      if (!existe.active) db.prepare('UPDATE clients SET active = 1 WHERE id = ?').run(existe.id);
      return buscarCliente(existe.id);
    }
    const id = novoId();
    db.prepare('INSERT INTO clients (id, name, active, created_at) VALUES (?, ?, 1, ?)').run(id, limpo, agoraIso());
    return buscarCliente(id);
  });
}

export function atualizarCliente(id, entrada) {
  return emTransacao(() => {
    if (!buscarCliente(id)) throw new ErroHttp(404, 'Cliente não encontrado.');
    if (entrada.name !== undefined) {
      const nome = textoLimpo(entrada.name, 80);
      if (!nome) throw new ErroHttp(400, 'Informe o nome do cliente.');
      if (ehNomeReservado(nome)) throw new ErroHttp(400, `"${nome}" não é nome de cliente.`);
      const outro = db.prepare('SELECT id FROM clients WHERE name = ? AND id <> ?').get(nome, id);
      if (outro) throw new ErroHttp(409, 'Já existe um cliente com esse nome.');
      db.prepare('UPDATE clients SET name = ? WHERE id = ?').run(nome, id);
    }
    if (entrada.active !== undefined) db.prepare('UPDATE clients SET active = ? WHERE id = ?').run(entrada.active ? 1 : 0, id);
    return buscarCliente(id);
  });
}
