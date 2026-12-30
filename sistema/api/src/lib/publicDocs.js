/** Tipos de documento publicados na apresentação do imóvel. */
const DOC_PUBLICOS = new Set(['planta', 'dwg', 'outro', 'inteligencia', 'rgi', 'habite_se', 'avcb', 'convencao', 'regimento', 'iptu_doc']);

const documentoPublico = d => DOC_PUBLICOS.has(d.tipo) || (d.tipo === 'pre_analise' && d.publicar === true);
module.exports = { DOC_PUBLICOS, documentoPublico };
