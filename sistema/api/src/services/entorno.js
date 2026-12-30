// Entorno do imóvel no nível da rua: estabelecimentos, transporte e a própria via, a partir do
// OpenStreetMap (Overpass API). É mapeamento colaborativo: as contagens são um piso, não um censo.
const fs = require('fs');
const path = require('path');
const { ehConcorrente } = require('../lib/segmentos');

// Os servidores públicos do Overpass oscilam (504/500 em horários de pico). Por isso:
// vários servidores e o resultado fica em disco — um entorno já consultado
// continua disponível mesmo com o serviço fora do ar.
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const CACHE_DIR = process.env.ENTORNO_CACHE_DIR || path.join(__dirname, '..', '..', 'cache', 'entorno');
const TTL = 30 * 24 * 60 * 60 * 1000;
const RAIO = 1000;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// "Av. Cônego Vasconcelos" e "Avenida Cônego Vasconcelos" são a mesma via: compara sem o tipo de logradouro
const nucleo = (s) => norm(s).replace(/^(rua|r|avenida|av|travessa|tv|estrada|estr|rodovia|rod|praca|pca|alameda|al|largo|lgo|ladeira|beco|via)\s+/, '');
const mesmaVia = (a, b) => { const x = nucleo(a), y = nucleo(b); return Boolean(x && y) && (x === y || x.includes(y) || y.includes(x)); };

// [rótulo, { chave OSM: valores }]. A primeira categoria que casar fica com o elemento.
const CATEGORIAS = [
  ['Shoppings e lojas de departamento', { shop: ['mall', 'department_store'] }],
  ['Supermercados e conveniência', { shop: ['supermarket', 'convenience', 'greengrocer', 'butcher', 'wholesale'] }],
  ['Alimentação (restaurantes, bares, cafés)', { amenity: ['restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'food_court', 'ice_cream'], shop: ['bakery', 'pastry', 'coffee'] }],
  ['Farmácias e saúde', { amenity: ['pharmacy', 'clinic', 'doctors', 'dentist', 'hospital'], shop: ['chemist', 'optician', 'medical_supply'] }],
  ['Bancos e serviços financeiros', { amenity: ['bank', 'bureau_de_change'], shop: ['lottery'] }],
  ['Moda, calçados e acessórios', { shop: ['clothes', 'shoes', 'bag', 'jewelry', 'boutique', 'fashion_accessories', 'watches'] }],
  ['Educação', { amenity: ['school', 'university', 'college', 'kindergarten', 'language_school'] }],
  ['Academias', { leisure: ['fitness_centre'] }],
  ['Hotéis', { tourism: ['hotel', 'hostel'] }],
  ['Estacionamentos', { amenity: ['parking'] }],
];
const OUTRAS_LOJAS = 'Outras lojas e serviços';
// BRT no OSM: estação (amenity=bus_station) ou parada com a rede/nome do sistema (BRT, TransOeste, Transcarioca,
// TransOlímpica, TransBrasil). Só paradas e estações: a via do corredor (highway=busway) também leva o nome do sistema.
const brt = (t) => (t.highway === 'bus_stop' || t.amenity === 'bus_station' || Boolean(t.public_transport))
  && /\b(BRT|Trans(Oeste|Carioca|Ol[ií]mpica|Brasil))\b/i.test([t.name, t.network, t.operator].filter(Boolean).join(' '));
const estacao = (t) => ['station', 'tram_stop'].includes(t.railway) || brt(t);
// Tipo da estação pelas etiquetas do OSM. Bonde de Santa Teresa e plano inclinado do Dona Marta ("Estação 1"...) não são VLT e ficam de fora.
function tipoEstacao(t) {
  if (!estacao(t) || !t.name) return null;
  if (brt(t)) return 'brt';
  if (t.railway === 'tram_stop' || t.station === 'light_rail' || t.light_rail === 'yes') return /bonde/i.test(t.network || '') || /^esta[cç][aã]o \d+$/i.test(t.name.trim()) ? null : 'vlt';
  return t.station === 'subway' || t.subway === 'yes' ? 'metro' : 'trem';
}
const TRANSPORTE = [
  ['Pontos de ônibus', (t) => t.highway === 'bus_stop' && !brt(t)],
  ['Estações de metrô', 'metro'],
  ['Estações de trem', 'trem'],
  ['Estações de BRT', 'brt'],
  ['Estações de VLT', 'vlt'],
  ['Terminais de barcas', (t) => t.amenity === 'ferry_terminal'],
];
// Geradores de fluxo: o mais próximo de cada tipo entra na lista de destaques
const DESTAQUES = [
  ['Estação (metrô, trem, BRT ou VLT)', estacao],
  ['Shopping', (t) => t.shop === 'mall'],
  ['Supermercado', (t) => t.shop === 'supermarket'],
  ['Banco', (t) => t.amenity === 'bank'],
  ['Farmácia', (t) => t.amenity === 'pharmacy'],
  ['Hospital', (t) => t.amenity === 'hospital'],
  ['Universidade ou faculdade', (t) => ['university', 'college'].includes(t.amenity)],
];
const VIAS = {
  motorway: 'Via expressa', trunk: 'Via expressa', primary: 'Via arterial principal', secondary: 'Via arterial secundária',
  tertiary: 'Via coletora', residential: 'Via local', living_street: 'Via local compartilhada', pedestrian: 'Calçadão (pedestres)',
  unclassified: 'Via local', service: 'Via de serviço',
};

function categoria(t) {
  for (const [rotulo, regras] of CATEGORIAS) {
    if (Object.entries(regras).some(([k, valores]) => valores.includes(t[k]))) return rotulo;
  }
  return t.shop && !['vacant', 'no'].includes(t.shop) ? OUTRAS_LOJAS : null;
}

function distancia(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6371000;
}

async function consultar(geo) {
  // Comércio, transporte e referências até 1 km (o raio dos documentos)
  const p = `(around:${RAIO},${geo.lat},${geo.lon})`, l = p;
  const query = `[out:json][timeout:90];(nwr${p}[amenity];nwr${p}[shop];nwr${p}[highway=bus_stop];nwr${p}[leisure=fitness_centre];nwr${p}[tourism~"^(hotel|hostel)$"];nwr${l}[railway~"^(station|tram_stop)$"];nwr${l}[shop~"^(mall|supermarket)$"];nwr${l}[amenity~"^(bank|pharmacy|hospital|university|college|ferry_terminal)$"];way(around:40,${geo.lat},${geo.lon})[highway][name];);out center tags;`;
  let erro;
  for (const url of ENDPOINTS) {
    try {
      const r = await fetch(url, {
        method: 'POST', signal: AbortSignal.timeout(75000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'prospeccao-brasil-inteligencia/1.0' },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!r.ok) throw new Error(`Overpass ${r.status}`);
      // Guarda só o que o resumo usa
      return ((await r.json()).elements || []).map(({ type, lat, lon, center, tags }) => ({ type, lat, lon, center, tags }));
    } catch (e) { erro = e; }
  }
  throw erro;
}

function lerCache(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return null; }
}

function resumir(elementos, geo, imovel) {
  const pontos = [];
  const vias = [];
  for (const e of elementos) {
    const t = e.tags || {};
    if (e.type === 'way' && t.highway && t.highway !== 'bus_stop' && t.name) vias.push(t);
    const pos = e.lat != null ? { lat: e.lat, lon: e.lon } : e.center;
    if (pos) pontos.push({ t, dist: distancia(geo, pos) });
  }
  pontos.sort((a, b) => a.dist - b.dist);

  const contar = (teste, raio) => pontos.filter((p) => p.dist <= raio && teste(p.t)).length;
  const linhas = [...CATEGORIAS.map(([r]) => r), OUTRAS_LOJAS]
    .map((rotulo) => ({ rotulo, r500: contar((t) => categoria(t) === rotulo, 500), r1000: contar((t) => categoria(t) === rotulo, RAIO) }));
  // Estação com vários elementos no mapa (prédio, plataformas, sentidos) conta uma vez, pelo nome
  const contarEstacoes = (tipo, raio) => new Set(pontos.filter((p) => p.dist <= raio && tipoEstacao(p.t) === tipo).map((p) => p.t.name.trim().toLowerCase())).size;
  const transporte = TRANSPORTE.map(([rotulo, teste]) => {
    const contagem = typeof teste === 'string' ? (raio) => contarEstacoes(teste, raio) : (raio) => contar(teste, raio);
    return { rotulo, r500: contagem(500), r1000: contagem(RAIO) };
  });
  const destaques = DESTAQUES.map(([rotulo, teste]) => {
    const p = pontos.find((x) => teste(x.t) && x.t.name);
    return p ? { rotulo, nome: p.t.name, dist: Math.round(p.dist / 10) * 10 } : null;
  }).filter(Boolean);

  // Estabelecimentos na própria rua: endereço OSM na mesma via ou a até 60 m do ponto
  const naRua = pontos
    .filter((p) => p.t.name && categoria(p.t) && (p.dist <= 60 || mesmaVia(imovel.endereco, p.t['addr:street'])))
    .slice(0, 14)
    .map((p) => ({ nome: p.t.name, categoria: categoria(p.t), dist: Math.round(p.dist / 10) * 10 }));

  // Só descreve a via se for a do cadastro; outra rua próxima seria informação errada
  const via = vias.find((v) => mesmaVia(imovel.endereco, v.name));
  const total = (campo) => linhas.reduce((n, l) => n + l[campo], 0);
  return {
    linhas, transporte, destaques, naRua,
    total500: total('r500'), total1000: total('r1000'),
    via: via ? {
      nome: via.name, tipo: VIAS[via.highway] || 'Via urbana',
      faixas: via.lanes || null, maoUnica: via.oneway === 'yes' ? 'Mão única' : via.oneway === 'no' ? 'Mão dupla' : null,
      velocidade: via.maxspeed ? `${via.maxspeed} km/h` : null,
    } : null,
  };
}

// Consultas em andamento por ponto: a pré-carga e o relatório aberto logo depois esperam a mesma consulta
const emAndamento = new Map();

// Elementos do OpenStreetMap em 1 km do ponto (cache em disco). `validade` (ms) é a idade máxima aceita do cache;
// passada dela, consulta de novo e, se o serviço falhar, devolve o que estava guardado.
async function carregar(geo, { validade = TTL } = {}) {
  const arquivo = path.join(CACHE_DIR, `${geo.lat.toFixed(4)}_${geo.lon.toFixed(4)}.json`);
  const salvo = lerCache(arquivo);
  if (salvo && Date.now() - salvo.t < validade) return salvo;
  try {
    const chave = arquivo;
    if (!emAndamento.has(chave)) emAndamento.set(chave, consultar(geo).finally(() => emAndamento.delete(chave)));
    const elementos = await emAndamento.get(chave);
    const t = Date.now();
    try { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(arquivo, JSON.stringify({ t, elementos })); } catch (e) { console.error('Cache de entorno:', e.message); }
    return { t, elementos };
  } catch (e) {
    console.error('Entorno (OSM) indisponível:', e.message);
    // Serviço fora do ar: vale a última consulta guardada, mesmo antiga
    return salvo;
  }
}

async function entorno(geo, imovel) {
  // Nos testes automatizados não há chamada externa
  if (!geo || process.env.NODE_ENV === 'test') return null;
  const dados = await carregar(geo);
  return dados ? { ...resumir(dados.elementos, geo, imovel), consultadoEm: dados.t } : null;
}

// Concorrentes de um segmento (lib/segmentos.js) em 1 km, do mais próximo ao mais distante.
// O mesmo estabelecimento costuma aparecer como ponto e como prédio: conta uma vez por nome a até 30 m.
function listarConcorrentes(elementos, geo, segmento) {
  const itens = [];
  for (const e of elementos) {
    const t = e.tags || {};
    const pos = e.lat != null ? { lat: e.lat, lon: e.lon } : e.center;
    if (!pos || !ehConcorrente(segmento, t)) continue;
    const dist = distancia(geo, pos);
    if (dist > RAIO) continue;
    const nome = t.name ? String(t.name).trim() : null;
    if (nome && itens.some((x) => x.nome && norm(x.nome) === norm(nome) && distancia(x.pos, pos) <= 30)) continue;
    itens.push({ nome, dist, pos });
  }
  itens.sort((a, b) => a.dist - b.dist);
  return { total: itens.length, itens: itens.slice(0, 30).map((x) => ({ nome: x.nome, dist: Math.max(10, Math.round(x.dist / 10) * 10) })) };
}

/** Fotografia dos concorrentes do segmento em 1 km, ou null se não há coordenadas ou o serviço não respondeu. */
async function concorrentes(geo, segmento, opcoes) {
  if (!geo || process.env.NODE_ENV === 'test') return null;
  const dados = await carregar(geo, opcoes);
  return dados ? { ...listarConcorrentes(dados.elementos, geo, segmento), consultadoEm: dados.t } : null;
}

module.exports = { entorno, resumir, concorrentes, listarConcorrentes, FONTE: 'OpenStreetMap (Overpass API) — mapeamento colaborativo' };
