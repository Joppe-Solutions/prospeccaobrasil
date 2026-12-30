// Segmentos das apresentações por segmento, na ordem da lista do cliente. A API tem a mesma lista
// (com as etiquetas de concorrentes) em `api/src/lib/segmentos.js`: mudar nos dois.
export const SEGMENTOS = [
  ['farmacias', 'Farmácias', 'F'], ['pet_shops', 'Pet Shops', 'PS'], ['cosmeticos', 'Cosméticos', 'C'], ['eventos', 'Eventos', 'E'],
  ['moveis', 'Móveis', 'M'], ['moda', 'Moda', 'MO'], ['padarias', 'Padarias', 'PA'], ['bicicletas_eletricas', 'Bicicletas Elétricas', 'BE'],
  ['produtos_naturais', 'Produtos Naturais', 'PN'], ['utilidades_domesticas', 'Utilidades Domésticas', 'UD'],
  ['semijoias_relogios', 'Semijoias/Relógios', 'SR'], ['oticas', 'Óticas', 'O'],
].map(([chave, nome, sufixo]) => ({ chave, nome, sufixo }));
