// Segmentos das apresentações por segmento: sufixo do código (PB-060-F) e as etiquetas do
// OpenStreetMap que identificam um concorrente. A lista e a ordem são as definidas pelo cliente;
// o frontend repete nome e sufixo em `frontend/src/lib/segmentos.js` (mudar nos dois).
const SEGMENTOS = [
  { chave: 'farmacias', nome: 'Farmácias', sufixo: 'F', tags: { amenity: ['pharmacy'], shop: ['chemist'] } },
  { chave: 'pet_shops', nome: 'Pet Shops', sufixo: 'PS', tags: { shop: ['pet', 'pet_grooming'] } },
  { chave: 'cosmeticos', nome: 'Cosméticos', sufixo: 'C', tags: { shop: ['cosmetics', 'perfumery'] } },
  { chave: 'eventos', nome: 'Eventos', sufixo: 'E', tags: { amenity: ['events_venue', 'conference_centre'], shop: ['party'] } },
  { chave: 'moveis', nome: 'Móveis', sufixo: 'M', tags: { shop: ['furniture', 'bed', 'kitchen', 'interior_decoration'] } },
  { chave: 'moda', nome: 'Moda', sufixo: 'MO', tags: { shop: ['clothes', 'shoes', 'boutique', 'fashion_accessories', 'bag'] } },
  { chave: 'padarias', nome: 'Padarias', sufixo: 'PA', tags: { shop: ['bakery', 'pastry'] } },
  // O OpenStreetMap não separa bicicletas elétricas: entram as lojas de bicicletas
  { chave: 'bicicletas_eletricas', nome: 'Bicicletas Elétricas', sufixo: 'BE', tags: { shop: ['bicycle'] } },
  { chave: 'produtos_naturais', nome: 'Produtos Naturais', sufixo: 'PN', tags: { shop: ['health_food', 'herbalist', 'nutrition_supplements', 'organic'] } },
  { chave: 'utilidades_domesticas', nome: 'Utilidades Domésticas', sufixo: 'UD', tags: { shop: ['houseware', 'variety_store', 'household_linen', 'kitchenware'] } },
  { chave: 'semijoias_relogios', nome: 'Semijoias/Relógios', sufixo: 'SR', tags: { shop: ['jewelry', 'watches'] } },
  { chave: 'oticas', nome: 'Óticas', sufixo: 'O', tags: { shop: ['optician'] } },
];
const porChave = (chave) => SEGMENTOS.find((s) => s.chave === chave) || null;
const porSufixo = (sufixo) => SEGMENTOS.find((s) => s.sufixo === String(sufixo || '').toUpperCase()) || null;
const codigoSegmento = (imovel, segmento) => `${imovel.codigo}-${segmento.sufixo}`;
const ehConcorrente = (segmento, tags = {}) => Object.entries(segmento.tags).some(([k, valores]) => valores.includes(tags[k]));

module.exports = { SEGMENTOS, porChave, porSufixo, codigoSegmento, ehConcorrente };
