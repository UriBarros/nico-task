import { db, agoraIso, novoId, emTransacao } from './db.mjs';
import { hashSenha, problemaNaSenha, emailValido, derrubarSessoes } from './auth.mjs';
import { ErroHttp, normalizarTelefone, variantesTelefone, semAcento, textoLimpo } from './comum.mjs';
import { semearBoasVindas } from './tarefas.mjs';
import { conectadosAoGoogle } from './google.mjs';
import { versoesDasFotos } from './fotos.mjs';

const PAPEIS = ['ceo', 'gestor'];
const CARGOS = ['desenvolvedor'];

function publica(row, completa) {
  if (!row) return null;
  const base = { id: row.id, name: row.name, role: row.role, cargo: row.role === 'ceo' ? row.cargo || null : null, active: Boolean(row.active) };
  if (!completa) return base;
  return { ...base, email: row.email, phone: row.phone, created_at: row.created_at };
}

export function existeAlguem() {
  return Boolean(db.prepare('SELECT 1 FROM users LIMIT 1').get());
}

export function buscarPessoa(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

/** Diretor vê contato de todos; gestor vê nome e papel (para saber quem pediu o quê). */
export function listarPessoas(quem) {
  const rows = db.prepare('SELECT * FROM users ORDER BY role = \'ceo\' DESC, active DESC, name COLLATE NOCASE').all();
  const google = conectadosAoGoogle();
  const fotos = versoesDasFotos();
  return rows.map((r) => {
    const completa = quem.role === 'ceo' || r.id === quem.id;
    const p = { ...publica(r, completa), foto: fotos.get(r.id) || null };
    return completa ? { ...p, google: google.has(r.id) } : p;
  });
}

export function pessoaPorTelefone(telefone) {
  const vars = variantesTelefone(telefone);
  if (!vars.length) return null;
  const marcas = vars.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM users WHERE active = 1 AND phone IN (${marcas})`).get(...vars) || null;
}

/**
 * Acha uma pessoa ativa pelo que alguém escreveria: id, telefone ou nome (sem acento,
 * pedaço do nome serve). Nome ambíguo vira erro com a lista, para a IA perguntar.
 */
export function resolverPessoa(texto) {
  const s = String(texto || '').trim();
  if (!s) return null;
  const porId = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(s);
  if (porId) return porId;
  if (/\d{8,}/.test(s.replace(/\D/g, ''))) {
    const porTel = pessoaPorTelefone(s);
    if (porTel) return porTel;
  }
  const alvo = semAcento(s);
  const ativos = db.prepare('SELECT * FROM users WHERE active = 1').all();
  const exatos = ativos.filter((p) => semAcento(p.name) === alvo || semAcento(p.name).split(/\s+/)[0] === alvo);
  if (exatos.length === 1) return exatos[0];
  const parciais = exatos.length ? exatos : ativos.filter((p) => semAcento(p.name).includes(alvo));
  if (parciais.length === 1) return parciais[0];
  if (parciais.length > 1) {
    throw new ErroHttp(409, `Mais de uma pessoa com "${s}": ${parciais.map((p) => p.name).join(', ')}. Diga qual.`, {
      candidatos: parciais.map((p) => ({ id: p.id, nome: p.name })),
    });
  }
  throw new ErroHttp(404, `Ninguém da equipe se chama "${s}".`);
}

function validarDados(entrada, { criando }) {
  const campos = {};
  if (criando || entrada.name !== undefined) {
    const nome = textoLimpo(entrada.name, 120);
    if (!nome) throw new ErroHttp(400, 'Informe o nome.');
    campos.name = nome;
  }
  if (criando || entrada.email !== undefined) {
    const email = String(entrada.email || '').trim().toLowerCase();
    if (!emailValido(email)) throw new ErroHttp(400, 'E-mail inválido.');
    campos.email = email;
  }
  if (entrada.phone !== undefined) {
    if (entrada.phone === null || String(entrada.phone).trim() === '') campos.phone = null;
    else {
      const tel = normalizarTelefone(entrada.phone);
      if (!tel) throw new ErroHttp(400, 'Telefone inválido. Use DDD + número, ex.: (85) 98888-7777.');
      campos.phone = tel;
    }
  }
  if (entrada.role !== undefined) {
    if (!PAPEIS.includes(entrada.role)) throw new ErroHttp(400, 'Papel inválido.');
    campos.role = entrada.role;
  }
  // Cargo só muda o nome na tela (Desenvolvedor tem o mesmo acesso do Diretor). Gestor não tem cargo.
  if (entrada.cargo !== undefined) {
    if (entrada.cargo === null || entrada.cargo === '') campos.cargo = null;
    else if (CARGOS.includes(entrada.cargo)) campos.cargo = entrada.cargo;
    else throw new ErroHttp(400, 'Cargo inválido.');
  }
  if (campos.role === 'gestor') campos.cargo = null;
  if (criando || entrada.password !== undefined) {
    const erro = problemaNaSenha(entrada.password);
    if (erro) throw new ErroHttp(400, erro);
    campos.password_hash = hashSenha(entrada.password);
  }
  return campos;
}

function conferirUnicos(campos, ignorarId = null) {
  if (campos.email) {
    const outro = db.prepare('SELECT id FROM users WHERE email = ? AND id <> ?').get(campos.email, ignorarId || '');
    if (outro) throw new ErroHttp(409, 'Já existe alguém com esse e-mail.');
  }
  if (campos.phone) {
    const vars = variantesTelefone(campos.phone);
    const marcas = vars.map(() => '?').join(',');
    const outro = db.prepare(`SELECT id FROM users WHERE phone IN (${marcas}) AND id <> ?`).get(...vars, ignorarId || '');
    if (outro) throw new ErroHttp(409, 'Esse telefone já é de outra pessoa da equipe.');
  }
}

/** Primeira conta do sistema: vira o Diretor. Só funciona com o banco vazio. */
export function criarPrimeiraConta(entrada) {
  return emTransacao(() => {
    if (existeAlguem()) throw new ErroHttp(409, 'A primeira conta já foi criada. Entre com e-mail e senha.');
    const campos = validarDados({ ...entrada, role: 'ceo' }, { criando: true });
    const id = novoId();
    const agora = agoraIso();
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, phone, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'ceo', ?, 1, ?, ?)`,
    ).run(id, campos.name, campos.email, campos.password_hash, campos.phone ?? null, agora, agora);
    semearBoasVindas(id);
    return publica(buscarPessoa(id), true);
  });
}

export function criarPessoa(entrada) {
  return emTransacao(() => {
    const campos = validarDados({ role: 'gestor', ...entrada }, { criando: true });
    conferirUnicos(campos);
    const id = novoId();
    const agora = agoraIso();
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, cargo, phone, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, campos.name, campos.email, campos.password_hash, campos.role, campos.cargo ?? null, campos.phone ?? null, agora, agora);
    return publica(buscarPessoa(id), true);
  });
}

/** Diretor edita qualquer um; cada pessoa edita o próprio nome, telefone e senha (em /api/eu). */
export function atualizarPessoa(quem, id, entrada) {
  return emTransacao(() => {
    const alvo = buscarPessoa(id);
    if (!alvo) throw new ErroHttp(404, 'Pessoa não encontrada.');
    const ehCeo = quem.role === 'ceo';
    if (!ehCeo && quem.id !== id) throw new ErroHttp(403, 'Sem permissão.');
    const permitido = ehCeo ? entrada : { name: entrada.name, phone: entrada.phone, password: entrada.password };
    const limpo = Object.fromEntries(Object.entries(permitido).filter(([, v]) => v !== undefined));
    const campos = validarDados(limpo, { criando: false });

    if (ehCeo && entrada.active !== undefined) campos.active = entrada.active ? 1 : 0;
    // Não dá para ficar sem Diretor ativo
    const perdeCeo = alvo.role === 'ceo' && ((campos.role && campos.role !== 'ceo') || campos.active === 0);
    if (perdeCeo) {
      const outros = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ceo' AND active = 1 AND id <> ?").get(id).n;
      if (!outros) throw new ErroHttp(409, 'A equipe precisa de pelo menos um Diretor ativo.');
    }
    conferirUnicos(campos, id);
    const chaves = Object.keys(campos);
    if (chaves.length) {
      db.prepare(`UPDATE users SET ${chaves.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(
        ...chaves.map((k) => campos[k]),
        agoraIso(),
        id,
      );
    }
    if (campos.password_hash || campos.active === 0) derrubarSessoes(id, quem.id === id ? quem.sessionId : null);
    return publica(buscarPessoa(id), true);
  });
}
