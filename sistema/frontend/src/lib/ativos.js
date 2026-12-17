export const categorias = { loja: 'Loja', predio: 'Prédio', terreno: 'Terreno', terreno_galpao: 'Terreno/Galpão', outro: 'Outro' };
export const ehTerreno = categoria => ['terreno', 'terreno_galpao'].includes(categoria);
export const remanescente = i => [i.areaTotal, i.areaRecuo].every(v => v != null && v !== '') && Number(i.areaTotal) >= Number(i.areaRecuo)
  ? Math.round((Number(i.areaTotal) - Number(i.areaRecuo)) * 100) / 100 : null;
export const caminhoAtivo = ativo => !ativo ? '/imoveis' : '/' + (ehTerreno(ativo.categoria) ? 'terrenos' : 'imoveis') + '/' + encodeURIComponent(ativo.codigo);
