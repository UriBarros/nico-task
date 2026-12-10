import express from 'express';
import crypto from 'node:crypto';
import { db, agoraIso, novoId } from './db.mjs';
import {
  abrirSessao,
  fecharSessao,
  pessoaDaSessao,
  exigirLogin,
  exigirCeo,
  conferirSenha,
  hashSenha,
  hashToken,
  limitador,
} from './auth.mjs';
import { ErroHttp, textoLimpo } from './comum.mjs';
import { FUSO, hoje } from './datas.mjs';
import { existeAlguem, criarPrimeiraConta, criarPessoa, atualizarPessoa, listarPessoas, buscarPessoa } from './pessoas.mjs';
import {
  listarTarefas,
  criarTarefa,
  atualizarTarefa,
  excluirTarefa,
  tarefaVisivel,
  listarChecklist,
  criarItem,
  atualizarItem,
  excluirItem,
  listarAndamento,
  registrarAndamento,
  listarEtiquetas,
  adicionarEtiqueta,
  removerEtiqueta,
} from './tarefas.mjs';
import {
  whatsappConfigurado,
  enviarTexto,
  lerLembretes,
  gravarLembretes,
  textoResumoManha,
  textoResumoFimDia,
} from './whatsapp.mjs';
import { conexaoAtual, conexaoPublica, salvarConexao, removerConexao, verificarConexao } from './conexao-whatsapp.mjs';

const semSessao = ({ sessionId, ...resto }) => resto; // eslint-disable-line no-unused-vars
const HASH_FALSO = hashSenha('senha-que-nao-existe-1');

const limiteLoginIp = limitador({ janelaMs: 15 * 60 * 1000, maximo: 30, chave: (req) => `ip:${req.ip}` });
const limiteLoginEmail = limitador({
  janelaMs: 15 * 60 * 1000,
  maximo: 10,
  chave: (req) => `email:${String(req.body?.email || '').toLowerCase().slice(0, 254)}`,
});

export function rotasDoPainel() {
  const r = express.Router();

  // ─── Sessão ───────────────────────────────────────────────────────────────
  r.get('/estado', (req, res) => {
    const p = pessoaDaSessao(req);
    res.json({ pessoa: p ? semSessao(p) : null, precisaPrimeiraConta: !existeAlguem(), fuso: FUSO, hoje: hoje() });
  });

  r.post('/primeira-conta', limiteLoginIp, (req, res) => {
    const pessoa = criarPrimeiraConta(req.body || {});
    abrirSessao(req, res, pessoa.id);
    res.status(201).json({ pessoa });
  });

  r.post('/entrar', limiteLoginIp, limiteLoginEmail, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const senha = String(req.body?.password || '');
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    // Confere contra um hash falso quando o e-mail não existe: o tempo de resposta não entrega quem tem conta.
    const ok = conferirSenha(senha, row?.password_hash || HASH_FALSO) && Boolean(row);
    if (!ok) throw new ErroHttp(401, 'E-mail ou senha incorretos.');
    if (!row.active) throw new ErroHttp(403, 'Seu acesso foi desativado. Fale com o CEO.');
    abrirSessao(req, res, row.id);
    res.json({ pessoa: semSessao(pessoaDaSessaoPorId(row.id)) });
  });

  r.post('/sair', (req, res) => {
    fecharSessao(req, res);
    res.json({ ok: true });
  });

  r.use(exigirLogin);

  // ─── Eu ───────────────────────────────────────────────────────────────────
  r.get('/eu', (req, res) => res.json({ pessoa: semSessao(req.pessoa) }));

  r.patch('/eu', (req, res) => {
    const b = req.body || {};
    const entrada = { name: b.name, phone: b.phone };
    if (b.password !== undefined) {
      const atual = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.pessoa.id);
      if (!conferirSenha(String(b.currentPassword || ''), atual.password_hash)) {
        throw new ErroHttp(400, 'A senha atual não confere.');
      }
      entrada.password = b.password;
    }
    const pessoa = atualizarPessoa(req.pessoa, req.pessoa.id, entrada);
    res.json({ pessoa });
  });

  // ─── Equipe ───────────────────────────────────────────────────────────────
  r.get('/pessoas', (req, res) => res.json({ pessoas: listarPessoas(req.pessoa) }));
  r.post('/pessoas', exigirCeo, (req, res) => res.status(201).json({ pessoa: criarPessoa(req.body || {}) }));
  r.patch('/pessoas/:id', exigirCeo, (req, res) => {
    res.json({ pessoa: atualizarPessoa(req.pessoa, req.params.id, req.body || {}) });
  });

  // ─── Tarefas ──────────────────────────────────────────────────────────────
  r.get('/tarefas', (req, res) => {
    const dias = Math.min(Math.max(Number(req.query.diasConcluidas) || 60, 1), 3650);
    res.json({ tarefas: listarTarefas(req.pessoa, { diasConcluidas: dias }), hoje: hoje() });
  });
  r.post('/tarefas', (req, res) => res.status(201).json({ tarefa: criarTarefa(req.pessoa, req.body || {}) }));
  r.patch('/tarefas/:id', (req, res) => res.json({ tarefa: atualizarTarefa(req.pessoa, req.params.id, req.body || {}) }));
  r.delete('/tarefas/:id', (req, res) => {
    excluirTarefa(req.pessoa, req.params.id);
    res.json({ ok: true });
  });
  r.get('/tarefas/:id/detalhes', (req, res) => {
    const tarefa = tarefaVisivel(req.pessoa, req.params.id);
    res.json({
      tarefa,
      checklist: listarChecklist(req.pessoa, tarefa.id),
      andamento: listarAndamento(req.pessoa, tarefa.id),
    });
  });

  r.post('/tarefas/:id/checklist', (req, res) => {
    res.status(201).json({ checklist: criarItem(req.pessoa, req.params.id, req.body || {}) });
  });
  r.patch('/checklist/:id', (req, res) => res.json({ checklist: atualizarItem(req.pessoa, req.params.id, req.body || {}) }));
  r.delete('/checklist/:id', (req, res) => res.json({ checklist: excluirItem(req.pessoa, req.params.id) }));

  r.post('/tarefas/:id/andamento', (req, res) => {
    res.status(201).json(registrarAndamento(req.pessoa, req.params.id, req.body || {}));
  });

  r.get('/etiquetas', (req, res) => res.json({ etiquetas: listarEtiquetas() }));
  r.post('/tarefas/:id/etiquetas', (req, res) => {
    res.status(201).json({ tarefa: adicionarEtiqueta(req.pessoa, req.params.id, req.body?.name) });
  });
  r.delete('/tarefas/:id/etiquetas/:tagId', (req, res) => {
    res.json({ tarefa: removerEtiqueta(req.pessoa, req.params.id, req.params.tagId) });
  });

  // ─── Ajustes (CEO) ────────────────────────────────────────────────────────
  const whatsappDaTela = () => ({ ...conexaoPublica(), modoTeste: process.env.NICO_WHATSAPP_FALSO === '1' });

  r.get('/ajustes', exigirCeo, (req, res) => {
    const tokens = db
      .prepare(
        `SELECT t.id, t.name, t.prefix, t.created_at, t.last_used_at, u.name AS created_by_name
         FROM api_tokens t LEFT JOIN users u ON u.id = t.created_by
         WHERE t.revoked_at IS NULL ORDER BY t.created_at DESC`,
      )
      .all();
    res.json({ whatsapp: whatsappDaTela(), lembretes: lerLembretes(), tokens, fuso: FUSO });
  });

  r.patch('/ajustes/lembretes', exigirCeo, (req, res) => res.json({ lembretes: gravarLembretes(req.body || {}) }));

  // Conexão do WhatsApp: o token entra aqui e nunca mais sai (a tela só vê ••••1234)
  r.put('/ajustes/whatsapp', exigirCeo, async (req, res) => {
    salvarConexao(req.body || {});
    await verificarConexao();
    res.json({ whatsapp: whatsappDaTela() });
  });

  r.delete('/ajustes/whatsapp', exigirCeo, (req, res) => {
    removerConexao();
    res.json({ whatsapp: whatsappDaTela() });
  });

  r.post('/ajustes/whatsapp/verificar', exigirCeo, async (req, res) => {
    if (!conexaoAtual()) throw new ErroHttp(400, 'Conecte o WhatsApp antes de verificar.');
    await verificarConexao();
    res.json({ whatsapp: whatsappDaTela() });
  });

  r.post('/ajustes/whatsapp/teste', exigirCeo, async (req, res) => {
    if (!whatsappConfigurado()) throw new ErroHttp(400, 'Conecte o WhatsApp aqui em Ajustes antes de enviar o teste.');
    if (!req.pessoa.phone) throw new ErroHttp(400, 'Cadastre seu telefone em Meu perfil para receber o teste.');
    const r2 = await enviarTexto(req.pessoa.phone, '✅ Teste do Nico Task: os avisos de tarefas vão chegar por aqui.');
    if (!r2.ok) {
      const nome = conexaoPublica().provedorNome || 'O provedor';
      const dica = r2.motivo === 'http_401' || r2.motivo === 'http_403' ? 'Confira o token da instância.' : 'Confira o endereço e se o WhatsApp da instância está conectado.';
      throw new ErroHttp(502, `${nome} não aceitou o envio (${r2.motivo}). ${dica}`);
    }
    res.json({ ok: true });
  });

  r.get('/ajustes/lembretes/previa', exigirCeo, (req, res) => {
    const pessoas = db.prepare('SELECT id, name, phone FROM users WHERE active = 1 ORDER BY name').all();
    res.json({
      manha: pessoas.map((p) => ({ nome: p.name, temTelefone: Boolean(p.phone), texto: textoResumoManha(p) })),
      fimDia: textoResumoFimDia(),
    });
  });

  r.post('/tokens', exigirCeo, (req, res) => {
    const nome = textoLimpo(req.body?.name, 60) || 'n8n';
    const token = `nt_${crypto.randomBytes(32).toString('base64url')}`;
    const id = novoId();
    db.prepare(
      'INSERT INTO api_tokens (id, name, prefix, token_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, nome, token.slice(0, 10), hashToken(token), req.pessoa.id, agoraIso());
    // O token aparece só agora; no banco fica só o hash.
    res.status(201).json({ id, name: nome, token });
  });

  r.delete('/tokens/:id', exigirCeo, (req, res) => {
    db.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(agoraIso(), req.params.id);
    res.json({ ok: true });
  });

  return r;
}

function pessoaDaSessaoPorId(id) {
  const p = buscarPessoa(id);
  return { id: p.id, name: p.name, email: p.email, role: p.role, phone: p.phone };
}
