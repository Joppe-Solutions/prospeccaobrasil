const express = require('express');
const ah = require('../middleware/async');
const { fail } = require('../lib/validar');
const modelo = import('../lib/negocio.mjs');

function numero(v, max = 999999999.99, min = 0) {
  if (!['string', 'number'].includes(typeof v) || !/^\d+(\.\d{1,2})?$/.test(String(v)) || +v < min || +v > max) fail('Confira os valores e percentuais (até duas casas decimais).');
  return +v;
}
function opcao(v, lista) {
  if (typeof v !== 'string' || !Object.hasOwn(lista, v)) fail('Opção inválida no negócio.');
  return v;
}
function data(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0,10) !== v) fail('Confira as datas do negócio.');
  return v;
}
function vinculo(v) {
  if (!['number', 'string'].includes(typeof v) || !Number.isSafeInteger(+v) || +v < 1) fail('Vínculo inválido.');
  return +v;
}
async function validar(b) {
  const { tipos, estados, categorias, pagadores, metodos, comissao, imposto } = await modelo;
  const tipo = opcao(b.tipo, tipos);
  const status = opcao(b.status, estados);
  const parceiroId = b.parceiroId ? vinculo(b.parceiroId) : null;
  const percentual = numero(b.percentual, 100);
  if (!parceiroId && percentual) fail('Selecione o executivo para dividir o lucro.');
  const n = { tipo, status, baseImposto: opcao(b.baseImposto ?? "total", { total: 1, empresa: 1 }), empresaId: vinculo(b.empresaId), imovelId: vinculo(b.imovelId), parceiroId, percentual,
    aliquota: numero(b.aliquota, 100), fechamento: b.fechamento || status === 'fechado' ? data(b.fechamento) : null };
  if (![b.receitas, b.despesas].every(rows => Array.isArray(rows) && rows.length <= 500 && rows.every(v => v && typeof v === 'object'))) fail('Lista de lançamentos inválida.');
  n.receitas = b.receitas.map(r => {
    if (typeof r.descricao !== 'string' || !r.descricao.trim()) fail('Descreva cada receita.');
    const metodo = opcao(r.metodo, metodos(tipo));
    const receita = { descricao: r.descricao.trim(), metodo, base: numero(r.base, undefined, 0.01),
      fator: metodo === 'fixo' ? null : numero(r.fator, metodo === 'alugueis' ? 1000 : 100, 0.01),
      data: data(r.data), status: opcao(r.status, { previsto: 1, recebido: 1 }) };
    if (!comissao(receita)) fail('A comissão deve ser de pelo menos um centavo.');
    return receita;
  });
  n.despesas = [];
  const calculado = imposto(n);
  let automaticos = 0;
  for (const d of b.despesas) {
    const categoria = opcao(d.categoria, categorias);
    const pagador = opcao(d.pagador, pagadores);
    if (!parceiroId && pagador !== 'empresa') fail('Escolha um executivo para o pagamento ou rateio.');
    const automatico = categoria === 'impostos' && d.automatico === true;
    if (automatico && ++automaticos > 1) fail('Já existe imposto automático para esta receita.');
    const valor = automatico ? calculado / 100 : numero(d.valor, undefined, 0.01);
    if (valor <= 0) fail('Confira a alíquota e a receita para calcular o imposto.');
    n.despesas.push({ categoria, pagador, automatico: automatico && d.status !== 'pago', valor, data: data(d.data), status: opcao(d.status, { pendente: 1, pago: 1 }) });
  }
  if (calculado && !n.despesas.some(d => d.categoria === 'impostos')) fail('Lance o imposto calculado ou reveja a alíquota.');
  return n;
}
module.exports = prisma => {
  const r = express.Router();
  r.get('/', ah(async (_, res) => {
    const [negocios, taxas, empresas, imoveis, parceiros] = await Promise.all([
      prisma.negocio.findMany({ orderBy: { id: 'desc' } }), prisma.aliquota.findMany(),
      prisma.empresa.findMany({ select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
      prisma.imovel.findMany({ select: { id: true, codigo: true, endereco: true }, orderBy: { codigo: 'asc' } }),
      prisma.parceiro.findMany({ select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
    ]);
    res.json({ negocios, empresas, imoveis, parceiros, taxas: Object.fromEntries(taxas.map(t => [t.tipo, t.percentual])) });
  }));
  r.put('/aliquotas', ah(async (req, res) => {
    const { tipos } = await modelo;
    await prisma.$transaction(Object.keys(tipos).map(tipo => {
      const percentual = numero(req.body[tipo], 100);
      return prisma.aliquota.upsert({ where: { tipo }, create: { tipo, percentual }, update: { percentual } });
    }));
    res.json({ ok: true });
  }));
  async function salvar(req, res) {
    const dados = await validar(req.body);
    const id = req.params.id && vinculo(req.params.id);
    const registro = await prisma.$transaction(async tx => {
      if (id) {
        const atual = await tx.negocio.findUnique({ where: { id } });
        if (!atual || atual.versao !== req.body.versao) fail('Negócio alterado. Recarregue a página antes de editar.', 409);
        for (const [lista, estado] of [['receitas', 'recebido'], ['despesas', 'pago']]) {
          const restantes = [...dados[lista]];
          for (const linha of atual[lista].filter(l => l.status === estado)) {
            const index = restantes.findIndex(item => Object.keys(linha).every(k => item[k] === linha[k]));
            if (index < 0) fail('Lançamentos pagos e recebidos devem permanecer no histórico.');
            restantes.splice(index, 1);
          }
        }
      }
      const salvo = id ? await tx.negocio.update({ where: { id }, data: { ...dados, versao: { increment: 1 } } }) : await tx.negocio.create({ data: dados });
      await tx.revisaoNegocio.create({ data: { negocioId: salvo.id, usuarioId: req.user.id, dados: { ...dados, versao: salvo.versao } } });
      return salvo;
    });
    res.json(registro);
  }
  r.post('/', ah(salvar));
  r.put('/:id', ah(salvar));
  return r;
};
