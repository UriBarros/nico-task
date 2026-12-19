// Clientes / lojas: cada demanda pode ser de um cliente (ex.: Mahalo, Grupo Holy).
// Qualquer pessoa da equipe cria um cliente novo ao digitar; o Diretor renomeia e desativa.
// O Diretor também marca os gestores de cada cliente e o restaurante do Nico que dá o financeiro.
import { db, agoraIso, novoId, emTransacao } from './db.mjs';
import { ErroHttp, textoLimpo } from './comum.mjs';

const gestoresDe = (clientId) =>
  db.prepare('SELECT user_id FROM client_managers WHERE client_id = ? ORDER BY created_at').all(clientId).map((g) => g.user_id);

const publico = (r) => ({
  id: r.id,
  name: r.name,
  active: Boolean(r.active),
  gestores: gestoresDe(r.id),
  nico: r.nico_restaurant_id ? { id: r.nico_restaurant_id, nome: r.nico_restaurant_name ?? '' } : null,
});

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

/** Ids dos clientes ativos que o gestor cuida. */
export function clientesDoGestor(userId) {
  return db
    .prepare('SELECT m.client_id FROM client_managers m JOIN clients c ON c.id = m.client_id WHERE m.user_id = ? AND c.active = 1')
    .all(userId)
    .map((r) => r.client_id);
}

/** Troca a lista de gestores do cliente. Só gestores ativos entram. */
export function definirGestores(clientId, userIds) {
  if (!Array.isArray(userIds)) throw new ErroHttp(400, 'Envie a lista de gestores.');
  const ids = [...new Set(userIds.map(String))];
  return emTransacao(() => {
    if (!buscarCliente(clientId)) throw new ErroHttp(404, 'Cliente não encontrado.');
    for (const id of ids) {
      const u = db.prepare('SELECT role, active FROM users WHERE id = ?').get(id);
      if (!u || !u.active) throw new ErroHttp(400, 'Pessoa não encontrada ou desativada.');
      if (u.role !== 'gestor') throw new ErroHttp(400, 'Só gestor entra como responsável pelo cliente (o Diretor já vê todos).');
    }
    db.prepare('DELETE FROM client_managers WHERE client_id = ?').run(clientId);
    const inserir = db.prepare('INSERT INTO client_managers (client_id, user_id, created_at) VALUES (?, ?, ?)');
    for (const id of ids) inserir.run(clientId, id, agoraIso());
    return buscarCliente(clientId);
  });
}

/** Liga (ou desliga, com null) o cliente a um restaurante do Nico. */
export function ligarAoNico(clientId, restaurante) {
  if (!buscarCliente(clientId)) throw new ErroHttp(404, 'Cliente não encontrado.');
  if (restaurante) {
    const outro = db.prepare('SELECT name FROM clients WHERE nico_restaurant_id = ? AND id <> ?').get(restaurante.id, clientId);
    if (outro) throw new ErroHttp(409, `Esse restaurante já está ligado ao cliente ${outro.name}.`);
  }
  db.prepare('UPDATE clients SET nico_restaurant_id = ?, nico_restaurant_name = ? WHERE id = ?').run(
    restaurante?.id ?? null,
    restaurante?.nome ?? null,
    clientId,
  );
  return buscarCliente(clientId);
}
