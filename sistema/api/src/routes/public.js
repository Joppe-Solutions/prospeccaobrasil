const { chave } = require('../lib/ativos');
const express = require('express');
const { custoTotal } = require('../services/inteligencia');
const asyncHandler = require('../middleware/async');
const { documentoPublico } = require('../lib/publicDocs');

const CAMPOS_PUBLICOS = [
  'id', 'codigo', 'titulo', 'tipo', 'categoria', 'status', 'endereco', 'numero', 'complemento',
  'bairro', 'cidade', 'uf', 'cep', 'latitude', 'longitude', 'areaTotal', 'areaUtil', 'profundidade', 'perimetro', 'areaRecuo', 'areaConstruida', 'areaLoteOriginal', 'pisoAreaVenda',
  'jirau', 'mezanino', 'peDireito', 'frenteImovel', 'vagas', 'acessibilidade', 'cdu', 'aluguel',
  'condominio', 'iptu', 'precoVenda', 'periodoContrato', 'googleMapsUrl', 'descricao', 'atualizadoEm',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Rate limit simples para captação pública (5 req / 10 min por IP)
const leadAttempts = new Map();
function leadLimiter(req, res, next) {
  const ip = req.ip;
  const now = Date.now();
  const rec = leadAttempts.get(ip) || { n: 0, reset: now + 10 * 60 * 1000 };
  if (now > rec.reset) { rec.n = 0; rec.reset = now + 10 * 60 * 1000; }
  if (leadAttempts.size > 5000) for (const [k, v] of leadAttempts) if (now > v.reset) leadAttempts.delete(k);
  rec.n++;
  leadAttempts.set(ip, rec);
  if (rec.n > Number(process.env.LEAD_RATE_LIMIT || 5)) return res.status(429).json({ error: 'Muitas tentativas. Tente novamente em alguns minutos.' });
  next();
}

module.exports = (prisma) => {
  const r = express.Router();

  // Dados públicos do imóvel para a página de apresentação
  r.get('/:grupo(imoveis|terrenos)/:codigo', asyncHandler(async (req, res) => {
    const i = await prisma.imovel.findUnique({
      where: chave(req.params.grupo, req.params.codigo),
      include: {
        fotos: { orderBy: [{ principal: 'desc' }, { ordem: 'asc' }] },
        areas: { orderBy: { ordem: 'asc' } },
        documentos: { orderBy: [{ ordem: 'asc' }, { id: 'asc' }] },
        analises: { orderBy: { criadoEm: 'desc' }, take: 1 },
      },
    });
    if (!i || i.status === 'inativo') return res.status(404).json({ error: 'Não encontrado' });

    // Lista explícita: campo novo no modelo só fica público se entrar aqui
    const safe = Object.fromEntries(CAMPOS_PUBLICOS.map((k) => [k, i[k]]));
    const analise = i.analises[0];
    res.json({
      ...safe,
      areas: i.areas.map(({ nome, area }) => ({ nome, area })),
      fotos: i.fotos.map(({ id, arquivo, legenda, ordem, principal }) => ({ id, arquivo, legenda, ordem, principal })),
      documentos: i.documentos
        .filter((d) => documentoPublico(d))
        .map(({ id, tipo, nome, url, arquivo, criadoEm }) => ({ id, tipo, nome, url, arquivo, criadoEm })),
      analise: analise ? { score: analise.score, resumo: analise.resumo, criadoEm: analise.criadoEm } : null,
      custoTotal: custoTotal(i),
    });
  }));

  // Captação pública de leads (formulário da landing). Sem autenticação, com rate limit.
  // Política de deduplicação: telefone é normalizado para dígitos; e-mail para minúsculas.
  // Mesmo contato + mesma mensagem em 24h = retry (não duplica). Mensagem diferente =
  // nova interação registrada em lead_interacoes, sem criar lead duplicado nem mesclar pessoas.
  r.post('/leads', leadLimiter, asyncHandler(async (req, res) => {
    const { nome, telefone, email, interesse, mensagem, origem } = req.body || {};
    const nomeLimpo = String(nome || '').trim();
    const telLimpo = String(telefone || '').replace(/\D/g, '');
    const emailLimpo = String(email || '').trim().toLowerCase();
    const msg = String(mensagem || '').trim();
    const interesseLimpo = String(interesse || '').trim();

    if (!nomeLimpo || nomeLimpo.length < 2) return res.status(400).json({ error: 'Nome obrigatório' });
    if (!telLimpo && !emailLimpo) return res.status(400).json({ error: 'Informe telefone ou e-mail' });
    if (emailLimpo && !EMAIL_RE.test(emailLimpo)) return res.status(400).json({ error: 'E-mail inválido' });

    // E-mail é identidade forte. Telefone sozinho só mescla se o nome também bater
    // (telefone compartilhado entre pessoas diferentes não deve fundir leads).
    const porEmail = emailLimpo ? await prisma.lead.findFirst({
      where: { email: emailLimpo },
      include: { interacoes: { orderBy: { criadoEm: 'desc' }, take: 1 } },
      orderBy: { criadoEm: 'desc' },
    }) : null;
    const porTel = !porEmail && telLimpo ? await prisma.lead.findFirst({
      where: { telefone: telLimpo },
      include: { interacoes: { orderBy: { criadoEm: 'desc' }, take: 1 } },
      orderBy: { criadoEm: 'desc' },
    }) : null;
    const existente = porEmail
      || (porTel && porTel.nome.trim().toLowerCase() === nomeLimpo.toLowerCase() ? porTel : null);

    if (existente) {
      const ultimaMsg = existente.interacoes[0]?.mensagem ?? existente.observacoes ?? '';
      if (ultimaMsg === msg) {
        // Retry técnico da mesma submissão
        return res.json({ ok: true, leadId: existente.id, duplicado: true });
      }
      // Nova interação do mesmo contato: preserva no histórico
      await prisma.leadInteracao.create({
        data: { leadId: existente.id, mensagem: msg || null, interesse: interesseLimpo || null },
      });
      if (interesseLimpo && !existente.interesse) {
        await prisma.lead.update({ where: { id: existente.id }, data: { interesse: interesseLimpo } });
      }
      return res.status(201).json({ ok: true, leadId: existente.id, novaInteracao: true });
    }

    const lead = await prisma.lead.create({
      data: {
        nome: nomeLimpo,
        telefone: telLimpo || null,
        email: emailLimpo || null,
        interesse: interesseLimpo || null,
        observacoes: msg || null,
        origem: origem === 'anuncio' || origem === 'indicacao' ? origem : 'site',
        status: 'novo',
        interacoes: { create: { mensagem: msg || null, interesse: interesseLimpo || null } },
      },
    });
    res.status(201).json({ ok: true, leadId: lead.id });
  }));

  return r;
};
