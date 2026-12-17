export const tipos = { locacao: 'Locação (expansão)', passagem_ponto: 'Passagem de ponto', venda: 'Venda de ativo' };
export const estados = { andamento: 'Em andamento', fechado: 'Fechado', cancelado: 'Cancelado' };
export const categorias = { planta: 'Cadista / planta', cartorio: 'Cartório', traslado: 'Traslado', impostos: 'Impostos', outros: 'Outros' };
export const pagadores = { empresa: 'Empresa', executivo: 'Executivo comercial', rateio: 'Rateio' };
export const bases = { locacao: 'Aluguel', passagem_ponto: 'Passagem', venda: 'Venda' };
export function metodos(tipo) {
  return { percentual: '% sobre o valor', ...(tipo === 'locacao' ? { alugueis: 'Nº de aluguéis' } : {}), ...(tipo !== 'venda' ? { fixo: 'Valor fixo' } : {}) };
}
const cents = n => Math.round(Number(n || 0) * 100);
const proporcao = (n, pct) => Math.round(n * cents(pct) / 10000);
export function comissao(r) {
  if (r.metodo === 'fixo') return cents(r.base);
  if (r.metodo === 'alugueis') return Math.round(cents(r.base) * cents(r.fator) / 100);
  return proporcao(cents(r.base), r.fator);
}
export function custo(d, n) {
  const valor = cents(d.valor);
  const empresa = d.pagador === 'empresa' ? valor : d.pagador === 'executivo' ? 0 : valor - proporcao(valor, n.percentual);
  return { empresa, executivo: valor - empresa };
}
export function resultado(n, mes = '') {
  let receita = 0, recebido = 0, despesas = 0, impostos = 0, pagar = 0;
  for (const r of n.receitas) {
    if (mes && !r.data.startsWith(mes)) continue;
    receita += comissao(r);
    if (r.status === 'recebido') recebido += comissao(r);
  }
  for (const d of n.despesas) {
    if (mes && !d.data.startsWith(mes)) continue;
    if (d.categoria === 'impostos') impostos += cents(d.valor);
    else despesas += cents(d.valor);
    if (d.status === 'pendente') pagar += cents(d.valor);
  }
  const lucro = receita - despesas - impostos;
  const executivo = proporcao(lucro, n.percentual);
  return { receita, recebido, receber: receita - recebido, despesas, impostos, pagar, lucro, executivo, empresa: lucro - executivo };
}
export const imposto = n => proporcao(resultado(n).receita, n.aliquota);
export const codigo = n => 'NEG-' + String(n.id).padStart(4, '0');
