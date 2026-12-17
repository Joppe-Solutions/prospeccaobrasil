const terrenos = ['terreno', 'terreno_galpao'];
const grupo = categoria => terrenos.includes(categoria) ? 'terrenos' : 'imoveis';
function filtroGrupo(tipo) {
  if (tipo === 'terrenos') return { categoria: { in: terrenos } };
  if (tipo === 'imoveis') return { OR: [{ categoria: null }, { categoria: { notIn: terrenos } }] };
  throw new Error('Grupo de ativo inválido');
}
const chave = (tipo, codigo) => ({ codigo, ...filtroGrupo(tipo) });
const apresentacao = i => '/apresentacao/' + grupo(i.categoria) + '/' + encodeURIComponent(i.codigo);
module.exports = { grupo, filtroGrupo, chave, apresentacao };
