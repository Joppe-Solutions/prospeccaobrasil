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
// Quem arca com cada despesa. Só os impostos reduzem o repasse do executivo (conforme "Quem paga");
// as demais despesas (planta, cartório, traslado...) são sempre da empresa e não entram no repasse.
export function custo(d, n) {
  const valor = cents(d.valor);
  if (d.categoria !== 'impostos') return { empresa: valor, executivo: 0 };
  const empresa = d.pagador === 'empresa' ? valor : d.pagador === 'executivo' ? 0 : valor - proporcao(valor, n.percentual);
  return { empresa, executivo: valor - empresa };
}
export function demonstrativo(n, mes = '') {
  let receita = 0, recebido = 0, despesas = 0, impostos = 0, pagar = 0;
  for (const r of n.receitas) {
    if (mes && !r.data.startsWith(mes)) continue;
    receita += comissao(r);
    if (r.status === 'recebido') recebido += comissao(r);
  }
  const parte = { receita: proporcao(receita, n.percentual), despesas: 0, impostos: 0 };
  for (const d of n.despesas) {
    if (mes && !d.data.startsWith(mes)) continue;
    parte[d.categoria === 'impostos' ? 'impostos' : 'despesas'] += custo(d, n).executivo;
    if (d.categoria === 'impostos') impostos += cents(d.valor);
    else despesas += cents(d.valor);
    if (d.status === 'pendente') pagar += cents(d.valor);
  }
  const lucro = receita - despesas - impostos;
  const executivo = parte.receita - parte.impostos - parte.despesas;
  const empresa = lucro - executivo;
  return {
    total: { receita, recebido, receber: receita - recebido, despesas, impostos, pagar, lucro, executivo, empresa },
    empresa: { receita: receita - parte.receita, despesas: despesas - parte.despesas, impostos: impostos - parte.impostos, lucro: empresa },
    executivo: { ...parte, lucro: executivo },
  };
}
export function resultado(n, mes) { return demonstrativo(n, mes).total; }
export function baseTributavel(n) {
  const valor = n.receitas.reduce((s,r) => s + comissao(r), 0);
  return n.baseImposto === 'empresa' ? valor - proporcao(valor, n.percentual) : valor;

}
export const imposto = n => proporcao(baseTributavel(n), n.aliquota);
export const codigo = n => 'NEG-' + String(n.id).padStart(4, '0');
