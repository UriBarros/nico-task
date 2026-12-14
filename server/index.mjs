import './env.mjs';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RAIZ, DB_PATH } from './db.mjs';
import { cabecalhosDeSeguranca, travaDeOrigem, limitador } from './auth.mjs';
import { ErroHttp } from './comum.mjs';
import { rotasDoPainel } from './rotas.mjs';
import { rotasApiV1 } from './api-v1.mjs';
import { rotaWebhookWhatsapp } from './nico-whatsapp.mjs';
import { ligarAvisos, iniciarAgendador } from './whatsapp.mjs';
import { conexaoPublica } from './conexao-whatsapp.mjs';
import { ligarGoogle, googleConfigurado } from './google.mjs';
import { FUSO } from './datas.mjs';
import { iniciarCopias } from './copias.mjs';
import { limparClientesReservados } from './clientes.mjs';
import { iniciarVisitas } from './visitas.mjs';

const DIST = path.join(RAIZ, 'dist');

export function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

  app.use(cabecalhosDeSeguranca);

  // WhatsApp -> Ray: endereço secreto, sem cookie. Antes do leitor de JSON geral porque o
  // provedor pode mandar a mídia junto (corpo grande).
  app.use(
    '/api/webhook/whatsapp',
    limitador({ janelaMs: 60 * 1000, maximo: 600, chave: (req) => `webhook:${req.ip}` }),
    (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    rotaWebhookWhatsapp(),
  );

  app.use(express.json({ limit: '200kb' }));

  // Sem cache nas respostas da API (dados de sessão)
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/saude', (req, res) => res.json({ ok: true }));

  // n8n: autenticado por token, sem cookie, sem trava de origem
  app.use('/api/v1', rotasApiV1());

  // Painel: cookie de sessão + trava de origem (CSRF)
  app.use(
    '/api',
    limitador({ janelaMs: 60 * 1000, maximo: process.env.NODE_ENV === 'test' ? 100000 : 600, chave: (req) => `painel:${req.ip}` }),
    travaDeOrigem,
    rotasDoPainel(),
  );

  app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

  // Arquivos do painel (depois de `npm run build`)
  if (fs.existsSync(DIST)) {
    app.use(
      express.static(DIST, {
        index: false,
        // /privacidade e /termos servem privacidade.html e termos.html (links exigidos pelo Google)
        extensions: ['html'],
        setHeaders: (res, arquivo) => {
          if (arquivo.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.get(/^(?!\/api\/).*/, (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(DIST, 'index.html'));
    });
  } else {
    app.get('/', (req, res) =>
      res.type('text').send('Painel ainda não compilado. Rode "npm run build" (produção) ou "npm run dev" (desenvolvimento).'),
    );
  }

  // Erros: ErroHttp vira { error } com o status certo; o resto é 500 sem detalhes para fora.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ErroHttp) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Pedido grande demais.' });
    console.error('[erro]', err);
    res.status(500).json({ error: 'Erro interno. Tente de novo.' });
  });

  return app;
}

export function iniciar() {
  const soltos = limparClientesReservados();
  if (soltos) console.log(`[clientes] ${soltos} cliente(s) com nome de filtro (ex.: "Todos os clientes") desativado(s); as demandas deles ficaram sem cliente.`);
  ligarAvisos();
  ligarGoogle();
  iniciarAgendador();
  iniciarCopias();
  iniciarVisitas();
  const app = criarApp();
  const host = process.env.HOST || '127.0.0.1';
  const porta = Number(process.env.PORT) || 4190;
  app.listen(porta, host, () => {
    console.log(`\n  to-do · Task.ia`);
    console.log(`  Painel:   http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${porta}`);
    console.log(`  Banco:    ${DB_PATH}`);
    console.log(`  Fuso:     ${FUSO}`);
    const wa = conexaoPublica();
    console.log(`  WhatsApp: ${wa.configurado ? `avisos ligados (${wa.provedorNome})` : 'não conectado (conecte em Ajustes)'}`);
    console.log(`  Google:   ${googleConfigurado() ? 'agenda disponível' : 'sem GOOGLE_CLIENT_ID/SECRET no .env'}\n`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) iniciar();
