export const categorias = { loja: 'Loja', predio: 'Prédio', terreno: 'Terreno', terreno_galpao: 'Terreno/Galpão', outro: 'Outro' };
export const ehTerreno = categoria => ['terreno', 'terreno_galpao'].includes(categoria);
export const caminhoAtivo = ativo => !ativo ? '/imoveis' : '/' + (ehTerreno(ativo.categoria) ? 'terrenos' : 'imoveis') + '/' + encodeURIComponent(ativo.codigo);
