require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const multer = require('multer');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const app = express();

// Segurança e performance
app.disable('x-powered-by');
app.set('trust proxy', 1); // atrás do Nginx — req.ip usa X-Forwarded-For do proxy
app.use(compression());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
// A API só é chamada pelo próprio sistema (mesma origem) e pela landing (captação de leads)
const ORIGENS = (process.env.CORS_ORIGINS || 'https://prospeccaobrasil.com.br,https://www.prospeccaobrasil.com.br,https://sistema.prospeccaobrasil.com.br')
  .split(',').map((o) => o.trim()).filter(Boolean);
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use(cors({ origin: (origin, cb) => cb(null, !origin || ORIGENS.includes(origin) || LOCAL.test(origin)) }));
app.use(express.json({ limit: '10mb' }));
// Entrega controlada de uploads: fotos e documentos de tipos públicos são abertos;
// documentos internos exigem autenticação (header Authorization ou ?token=).
const { documentoPublico } = require('./lib/publicDocs');
const { usuarioDaRequisicao } = require('./middleware/auth');
app.get('/uploads/:arquivo', async (req, res) => {
  const arquivo = path.basename(String(req.params.arquivo || ''));
  if (!arquivo || arquivo !== req.params.arquivo) return res.status(400).end();
  const filePath = path.join(__dirname, '..', 'uploads', arquivo);
  if (!require('fs').existsSync(filePath)) return res.status(404).json({ error: 'Não encontrado' });
  try {
    const comprovante = await prisma.lancamento.findFirst({ where: { comprovante: arquivo }, select: { id: true } });
    if (comprovante) {
      // Comprovante financeiro: exige sessão de administrador
      const usuario = await usuarioDaRequisicao(req);
      if (usuario?.role !== 'admin') return res.status(401).json({ error: 'Documento restrito' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.sendFile(filePath);
    }
    const modelo = await prisma.modeloContrato.findFirst({ where: { arquivo } });
    if (modelo) {
      // Modelo de contrato: interno, baixa com o nome original
      if (!(await usuarioDaRequisicao(req))) return res.status(401).json({ error: 'Documento restrito' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.download(filePath, modelo.arquivoNome || arquivo);
    }
    const doc = await prisma.imovelDocumento.findFirst({ where: { arquivo } });
    if (doc && !documentoPublico(doc)) {
      // Documento privado: exige sessão válida
      if (!(await usuarioDaRequisicao(req))) return res.status(401).json({ error: 'Documento restrito' });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.sendFile(filePath);
    }
    if (!doc) {
      const foto = await prisma.imovelFoto.findFirst({ where: { arquivo } });
      if (!foto) return res.status(404).json({ error: 'Não encontrado' });
    }
    res.setHeader('Cache-Control', doc?.tipo === 'pre_analise' ? 'no-store' : 'public, max-age=86400');
    res.sendFile(filePath);
  } catch (e) { res.status(500).json({ error: 'Erro interno' }); }
});
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1d' }));

// Rate limit simples no login (10 tentativas / 5 min por IP)
const attempts = new Map();
app.use('/api/auth/login', (req, res, next) => {
  const ip = req.ip;
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, reset: now + 5 * 60 * 1000 };
  if (now > rec.reset) { rec.n = 0; rec.reset = now + 5 * 60 * 1000; }
  if (attempts.size > 5000) for (const [k, v] of attempts) if (now > v.reset) attempts.delete(k);
  rec.n++;
  attempts.set(ip, rec);
  const max = Number(process.env.LOGIN_RATE_LIMIT || 10);
  if (rec.n > max) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 5 minutos.' });
  next();
});

app.use('/api/auth', require('./routes/auth')(prisma));
app.use('/api/demandas', require('./routes/demandas')(prisma));
app.use('/api/propostas', require('./routes/propostas')(prisma));
app.use('/api/glossario', require('./routes/glossario')(prisma));
app.use('/api/benchmarks', require('./routes/benchmarks')(prisma));
app.use('/api/modelos-contrato', require('./routes/modelosContrato')(prisma));
app.use('/api/empresas', require('./routes/empresas')(prisma));
app.use('/api/leads', require('./routes/leads')(prisma));
app.use('/api/proprietarios', require('./routes/proprietarios')(prisma));
app.use('/api/parceiros', require('./routes/parceiros')(prisma));
const ativos = require('./routes/imoveis');
app.use('/api/imoveis', ativos(prisma, 'imoveis'));
app.use('/api/terrenos', ativos(prisma, 'terrenos'));
app.use('/api/ativos', ativos(prisma));
app.use('/api/oportunidades', require('./routes/oportunidades')(prisma));
app.use('/api/financeiro', require('./routes/financeiro')(prisma));
app.use('/api/documentos', require('./routes/documentos')(prisma));
app.use('/api/inteligencia', require('./routes/inteligencia')(prisma));
app.use('/api/dashboard', require('./routes/dashboard')(prisma));
app.use('/api/usuarios', require('./routes/usuarios')(prisma));
app.use('/api/public', require('./routes/public')(prisma));
app.use('/apresentacao', require('./routes/apresentacao')(prisma));
app.use('/inteligencia', require('./routes/inteligenciaDoc')(prisma));
app.use('/proposta', require('./routes/propostaDoc')(prisma));

app.get('/api/healthz', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false, error: 'Banco indisponível' });
  }
});
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (err instanceof multer.MulterError || (err && /não permitido|File too large|Unexpected field/i.test(err.message || ''))) {
    return res.status(400).json({ error: err.message || 'Upload inválido' });
  }
  // Prisma: registro inexistente e vínculo que impede a operação não são erro interno
  if (err?.code === 'P2025') return res.status(404).json({ error: 'Registro não encontrado' });
  if (err?.code === 'P2003') return res.status(409).json({ error: 'Registro possui vínculos e não pode ser alterado ou excluído' });
  const status = Number(err?.status || err?.statusCode);
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: err.message || 'Erro na requisição' });
  }
  res.status(500).json({ error: 'Erro interno' });
});

// Acesso direto ou atualização da ficha deve preservar o status HTTP.
app.get(['/:grupo(imoveis|terrenos)/:codigo', '/:grupo(imoveis|terrenos)/:codigo/editar'], require('./middleware/async')(async (req, res, next) => {
  const { chave } = require('./lib/ativos');
  const registro = await prisma.imovel.findUnique({ where: chave(req.params.grupo, req.params.codigo), select: { id: true } });
  if (registro) return next();
  res.status(404).type('html').send('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Registro não encontrado</title><main style="font:18px system-ui;color:#153c34;margin:12vh auto;max-width:36rem"><h1>404 · Registro não encontrado</h1><p>Confira a categoria e o código do ativo.</p><a href="/' + req.params.grupo + '">Voltar à lista</a></main></html>');
}));
// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e));
process.on('uncaughtException', (e) => console.error('uncaughtException:', e));

module.exports = { app, prisma };
