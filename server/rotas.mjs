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
import { FUSO, hoje, dataValida } from './datas.mjs';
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
  textoCobrancaSemanal,
} from './whatsapp.mjs';
import { salvarFoto, apagarFoto, fotoDe } from './fotos.mjs';
import { conversar, mensagensDe, apagarConversa, nicoPublico, salvarChaveDoNico, removerChaveDoNico } from './nico.mjs';
import { segredoDoWebhook, novoSegredoDoWebhook } from './nico-whatsapp.mjs';
import { listarClientes, clientePorNome, atualizarCliente, clientesDoGestor, definirGestores, ligarAoNico } from './clientes.mjs';
import {
  plataformaPublica,
  plataformaConfigurada,
  salvarPlataforma,
  removerPlataforma,
  listarRestaurantes,
  buscarRestaurante,
  periodoDe,
  numerosDeVarios,
} from './nico-plataforma.mjs';
import { listarVisitas, criarVisita, atualizarVisita, excluirVisita, importarVisitas, buscarVisita } from './visitas.mjs';
import { listarAtividade, historicoDaVisita } from './atividade.mjs';
import { conexaoAtual, conexaoPublica, salvarConexao, removerConexao, verificarConexao } from './conexao-whatsapp.mjs';
import {
  googleConfigurado,
  estadoGoogle,
  urlDeAutorizacao,
  concluirConexao,
  sincronizarTudo,
  desconectar,
} from './google.mjs';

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
    if (!ok) {
      // Fica no log do contêiner: muitas linhas seguidas = alguém tentando adivinhar senha.
      console.warn(`[login] senha errada · e-mail=${email.slice(0, 80)} · ip=${req.ip}`);
      throw new ErroHttp(401, 'E-mail ou senha incorretos.');
    }
    if (!row.active) throw new ErroHttp(403, 'Seu acesso foi desativado. Fale com o Diretor.');
    abrirSessao(req, res, row.id);
    res.json({ pessoa: semSessao(pessoaDaSessaoPorId(row.id)) });
  });

  r.post('/sair', (req, res) => {
    fecharSessao(req, res);
    res.json({ ok: true });
  });

  // Volta do Google (navegação do navegador, não fetch): quem pediu vem do state, não do cookie.
  r.get('/google/callback', async (req, res) => {
    if (req.query.error) return res.redirect('/perfil?google=cancelado');
    try {
      await concluirConexao({ code: req.query.code, state: req.query.state });
      res.redirect('/perfil?google=ok');
    } catch (e) {
      console.warn('[google] conexão falhou:', e?.message || e);
      res.redirect('/perfil?google=erro');
    }
  });

  r.use(exigirLogin);

  // ─── Google Agenda (cada pessoa conecta a sua) ──────────────────────────────
  r.get('/google', (req, res) => res.json({ google: estadoGoogle(req.pessoa.id) }));

  r.get('/google/conectar', (req, res) => {
    if (!googleConfigurado()) return res.redirect('/perfil?google=nao_configurado');
    res.redirect(urlDeAutorizacao(req.pessoa.id));
  });

  r.post('/google/sincronizar', async (req, res) => {
    if (!estadoGoogle(req.pessoa.id).conectado) throw new ErroHttp(400, 'Conecte sua agenda antes de sincronizar.');
    const r2 = await sincronizarTudo(req.pessoa.id);
    res.json({ ...r2, google: estadoGoogle(req.pessoa.id) });
  });

  r.delete('/google', async (req, res) => {
    await desconectar(req.pessoa.id);
    res.json({ google: estadoGoogle(req.pessoa.id) });
  });

  // ─── Ray (assistente com IA) ─────────────────────────────────────────────────
  const limiteNico = limitador({ janelaMs: 60 * 1000, maximo: 20, chave: (req) => `nico:${req.pessoa.id}` });

  r.get('/nico', (req, res) => res.json({ nico: { configurado: nicoPublico().configurado }, mensagens: mensagensDe(req.pessoa.id) }));

  r.post('/nico', limiteNico, async (req, res) => {
    const texto = String(req.body?.mensagem ?? '').trim();
    if (!texto) throw new ErroHttp(400, 'Escreva uma mensagem.');
    if (texto.length > 4000) throw new ErroHttp(400, 'Mensagem grande demais (máximo 4000 caracteres).');
    const r2 = await conversar(req.pessoa, { conteudo: [{ type: 'text', text: texto }], textoGuardado: texto, canal: 'painel' });
    res.json({ mensagens: r2.mensagens, mudou: r2.mudou });
  });

  r.delete('/nico', (req, res) => {
    apagarConversa(req.pessoa.id);
    res.json({ ok: true });
  });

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

  // Clientes / lojas: qualquer um cria ao digitar; o Diretor renomeia e desativa
  r.get('/clientes', (req, res) => res.json({ clientes: listarClientes() }));
  r.post('/clientes', (req, res) => res.status(201).json({ cliente: clientePorNome(req.body?.name) }));
  r.patch('/clientes/:id', exigirCeo, (req, res) => res.json({ cliente: atualizarCliente(req.params.id, req.body || {}) }));

  // Aba Clientes: o Diretor (e o Desenvolvedor) vê todos; o gestor, só os clientes que ele cuida.
  // Os números vêm do Nico (a plataforma de lojas), pelo restaurante ligado a cada cliente.
  r.get('/clientes/financeiro', async (req, res) => {
    const pedido = String(req.query.periodo || 'mes');
    const periodo = periodoDe(['mes', 'mes-anterior', '7d'].includes(pedido) ? pedido : 'mes');
    let clientes = listarClientes().filter((c) => c.active);
    if (req.pessoa.role !== 'ceo') {
      const meus = new Set(clientesDoGestor(req.pessoa.id));
      clientes = clientes.filter((c) => meus.has(c.id));
    }
    const configurado = plataformaConfigurada();
    const ligados = configurado ? [...new Set(clientes.filter((c) => c.nico).map((c) => c.nico.id))] : [];
    const numeros = await numerosDeVarios(ligados, periodo);
    res.json({
      periodo,
      nico: { configurado },
      clientes: clientes.map((c) => ({ ...c, ...(c.nico && numeros.get(c.nico.id)) })),
    });
  });
  r.put('/clientes/:id/gestores', exigirCeo, (req, res) => res.json({ cliente: definirGestores(req.params.id, req.body?.gestores) }));
  r.put('/clientes/:id/nico', exigirCeo, async (req, res) => {
    const id = req.body?.restaurante_id;
    if (!id) return res.json({ cliente: ligarAoNico(req.params.id, null) });
    const restaurante = await buscarRestaurante(String(id));
    if (!restaurante) throw new ErroHttp(404, 'Restaurante não encontrado no Nico.');
    res.json({ cliente: ligarAoNico(req.params.id, restaurante) });
  });
  r.get('/nico-plataforma/restaurantes', exigirCeo, async (req, res) => res.json({ restaurantes: await listarRestaurantes() }));

  // Foto de perfil: qualquer pessoa logada vê; cada um troca só a sua.
  r.get('/pessoas/:id/foto', (req, res) => {
    const f = fotoDe(String(req.params.id));
    if (!f) return res.status(404).json({ error: 'Sem foto.' });
    res.setHeader('Content-Type', f.mime);
    // O endereço leva ?v=<versão>: quando a foto muda, o endereço muda.
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(Buffer.from(f.image));
  });
  r.put('/eu/foto', (req, res) => {
    salvarFoto(req.pessoa.id, req.body?.imagem);
    res.json({ pessoas: listarPessoas(req.pessoa) });
  });
  r.delete('/eu/foto', (req, res) => {
    apagarFoto(req.pessoa.id);
    res.json({ pessoas: listarPessoas(req.pessoa) });
  });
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

  // ─── Agenda de visitas ────────────────────────────────────────────────────
  r.get('/visitas', (req, res) => {
    const q = req.query;
    res.json({ visitas: listarVisitas(req.pessoa, { de: String(q.de || ''), ate: String(q.ate || ''), pessoaId: q.pessoa }) });
  });
  r.post('/visitas', (req, res) => res.status(201).json(criarVisita(req.pessoa, req.body || {})));
  r.post('/visitas/importar', (req, res) => res.json(importarVisitas(req.pessoa, req.body || {})));
  r.patch('/visitas/:id', (req, res) => res.json({ visita: atualizarVisita(req.pessoa, req.params.id, req.body || {}) }));
  r.delete('/visitas/:id', (req, res) => res.json(excluirVisita(req.pessoa, req.params.id, { proximas: req.query.proximas === '1' })));

  // ─── Atividade: o que cada um fez (só Diretor e Desenvolvedor) ─────────────
  r.get('/atividade', exigirCeo, (req, res) => {
    const q = req.query;
    const tipo = ['tarefas', 'visitas'].includes(q.tipo) ? q.tipo : 'tudo';
    const filtro = (v) => (v && v !== 'todos' ? String(v) : null);
    res.json(listarAtividade({ de: String(q.de || ''), ate: String(q.ate || ''), pessoa: filtro(q.pessoa), cliente: filtro(q.cliente), tipo }));
  });
  r.get('/visitas/:id/historico', exigirCeo, (req, res) => {
    if (!buscarVisita(req.params.id)) throw new ErroHttp(404, 'Visita não encontrada.');
    res.json({ historico: historicoDaVisita(req.params.id) });
  });

  // ─── Ajustes (Diretor) ────────────────────────────────────────────────────────
  const whatsappDaTela = () => ({ ...conexaoPublica(), modoTeste: process.env.NICO_WHATSAPP_FALSO === '1' });

  r.get('/ajustes', exigirCeo, (req, res) => {
    const tokens = db
      .prepare(
        `SELECT t.id, t.name, t.prefix, t.created_at, t.last_used_at, u.name AS created_by_name
         FROM api_tokens t LEFT JOIN users u ON u.id = t.created_by
         WHERE t.revoked_at IS NULL ORDER BY t.created_at DESC`,
      )
      .all();
    res.json({ whatsapp: whatsappDaTela(), nico: nicoDaTela(), plataformaNico: plataformaPublica(), lembretes: lerLembretes(), tokens, fuso: FUSO });
  });

  // Ray: chave da Anthropic (entra e nunca mais sai) e o endereço que recebe o WhatsApp
  const nicoDaTela = () => ({ ...nicoPublico(), webhook: `/api/webhook/whatsapp/${segredoDoWebhook()}` });

  r.put('/ajustes/nico', exigirCeo, (req, res) => {
    salvarChaveDoNico(req.body?.chave);
    res.json({ nico: nicoDaTela() });
  });

  r.delete('/ajustes/nico', exigirCeo, (req, res) => {
    removerChaveDoNico();
    res.json({ nico: nicoDaTela() });
  });

  r.post('/ajustes/nico/novo-endereco', exigirCeo, (req, res) => {
    novoSegredoDoWebhook();
    res.json({ nico: nicoDaTela() });
  });

  // Nico (plataforma de lojas): endereço e chave da API, conferidos antes de salvar
  r.put('/ajustes/plataforma-nico', exigirCeo, async (req, res) => res.json({ plataformaNico: await salvarPlataforma(req.body || {}) }));
  r.delete('/ajustes/plataforma-nico', exigirCeo, (req, res) => res.json({ plataformaNico: removerPlataforma() }));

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
    const r2 = await enviarTexto(req.pessoa.phone, '✅ Teste do to-do · Task.ia: os avisos de tarefas vão chegar por aqui.');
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
      semanal: textoCobrancaSemanal(),
    });
  });

  // Manda a cobrança semanal agora para o grupo (para testar ou cobrar fora do dia)
  r.post('/ajustes/whatsapp/grupo/enviar', exigirCeo, async (req, res) => {
    if (!whatsappConfigurado()) throw new ErroHttp(400, 'Conecte o WhatsApp aqui em Ajustes antes de enviar.');
    const grupo = lerLembretes().grupo;
    if (!grupo) throw new ErroHttp(400, 'Informe e salve o ID do grupo antes de enviar.');
    const texto = textoCobrancaSemanal();
    if (!texto) throw new ErroHttp(400, 'Cadastre gestores em Equipe antes de enviar a cobrança.');
    const r2 = await enviarTexto(grupo, texto);
    if (!r2.ok) throw new ErroHttp(502, `O provedor não aceitou o envio para o grupo (${r2.motivo}). Confira o ID do grupo e se o número está nele.`);
    res.json({ ok: true });
  });

  // ─── Reuniões de alinhamento (Diretor) ────────────────────────────────────
  const listarReunioes = () =>
    db
      .prepare(
        `SELECT m.id, m.held_on, m.notes, m.created_at, u.name AS created_by_name
         FROM meetings m LEFT JOIN users u ON u.id = m.created_by
         ORDER BY m.held_on DESC, m.created_at DESC LIMIT 30`,
      )
      .all();

  r.get('/reunioes', exigirCeo, (req, res) => res.json({ reunioes: listarReunioes() }));

  r.post('/reunioes', exigirCeo, (req, res) => {
    const dia = req.body?.held_on ? String(req.body.held_on) : hoje();
    if (!dataValida(dia)) throw new ErroHttp(400, 'Data da reunião inválida.');
    db.prepare('INSERT INTO meetings (id, held_on, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(
      novoId(),
      dia,
      textoLimpo(req.body?.notes, 5000),
      req.pessoa.id,
      agoraIso(),
    );
    res.status(201).json({ reunioes: listarReunioes() });
  });

  r.delete('/reunioes/:id', exigirCeo, (req, res) => {
    db.prepare('DELETE FROM meetings WHERE id = ?').run(req.params.id);
    res.json({ reunioes: listarReunioes() });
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
