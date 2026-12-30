const { Prisma } = require('@prisma/client');
const { documentoPublico } = require('../lib/publicDocs');
const styles = require('./apresentacao.styles');
const G = require('./graficos');

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const present = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const money = value => present(value) ? Number(value).toLocaleString('pt-BR', {
  style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2,
}) : 'Sob consulta';
const measure = (value, unit = 'm²') => present(value)
  ? `${Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit}`
  : 'Não informada';
const uploadUrl = filename => `/uploads/${encodeURIComponent(filename)}`;
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
const address = i => [i.endereco, i.numero].filter(Boolean).join(', ') + (i.complemento ? ` - ${i.complemento}` : '');
const MAPS_AUTO = 'https://www.google.com/maps/search/?api=1&query=';
// Link manual (colado no cadastro) vence; depois as coordenadas exatas; por fim o endereço.
// Conversa no WhatsApp já com o imóvel identificado (QR do cartão de visita na 2ª folha)
const whatsappUrl = i => `https://wa.me/5521998423232?text=${encodeURIComponent(`Olá! Tenho interesse no imóvel ${i.codigo}${i.titulo ? ` (${i.titulo})` : ''} e gostaria de agendar uma visita.`)}`;
function locationUrl(i) {
  const manual = safeUrl(i.googleMapsUrl);
  if (manual && !manual.startsWith(MAPS_AUTO)) return manual;
  if (i.latitude != null && i.longitude != null && Number.isFinite(Number(i.latitude)) && Number.isFinite(Number(i.longitude))) {
    return MAPS_AUTO + encodeURIComponent(`${Number(i.latitude)},${Number(i.longitude)}`);
  }
  return MAPS_AUTO + encodeURIComponent([address(i), i.bairro, i.cidade, i.uf, i.cep].filter(Boolean).join(', '));
}
const labels = {
  pre_analise: 'Pré-Análise', planta: 'Planta do imóvel', dwg: 'Planta DWG', outro: 'Outro documento', inteligencia: 'Flash de Mercado', rgi: 'RGI', habite_se: 'Habite-se',
  avcb: 'AVCB', convencao: 'Convenção de condomínio', regimento: 'Regimento interno', iptu_doc: 'IPTU',
};
const statuses = { disponivel: 'Disponível', em_analise: 'Em análise', concluido: 'Concluído' };
const { apresentacao } = require('../lib/ativos');
const categories = { loja: 'Loja', predio: 'Prédio', terreno: 'Terreno', terreno_galpao: 'Terreno/Galpão', outro: 'Imóvel comercial' };

// Mapa do endereço, centralizado no ponto do imóvel, com marcador. `m` é a imagem do Google
// ({ imagem }) ou a grade de tiles do OpenStreetMap ({ tiles }). Posição só por rua = aproximada.
function mapFigure(i, m) {
  const aproximada = m.precisao === 'rua';
  const corpo = m.imagem
    ? `<img class="map-img" src="${esc(m.imagem)}" alt="Mapa com a localização do imóvel ${esc(i.codigo)}" loading="eager">`
    : `<span class="map-tiles" style="width:${m.w}px;height:${m.h}px;transform:translate(${-m.px.toFixed(1)}px,${-m.py.toFixed(1)}px)">${m.tiles.map(t => `<img src="https://tile.openstreetmap.org/${m.z}/${t.x}/${t.y}.png" alt="" width="256" height="256" style="left:${t.left}px;top:${t.top}px" crossorigin="anonymous">`).join('')}</span>
<svg class="map-pin" width="30" height="40" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 39C15 39 28 23.5 28 14A13 13 0 0 0 2 14C2 23.5 15 39 15 39Z" fill="#153c34" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#d5ad62"/></svg>
<span class="map-attr">© OpenStreetMap</span>`;
  return `<figure class="hero-map"><a class="map" href="${esc(locationUrl(i))}" target="_blank" rel="noopener noreferrer" aria-label="Abrir a localização do imóvel no Google Maps">${corpo}</a><figcaption>${aproximada ? 'Localização aproximada' : 'Localização'}<span>${esc([i.bairro, i.cidade].filter(Boolean).join(' · '))}</span></figcaption></figure>`;
}

// Indicadores de inteligência territorial e comercial: moradores no raio de 1 km (setores do Censo IBGE Atualizado; sem eles, o bairro) e entorno (OpenStreetMap), na 2ª folha (onde ficavam os documentos técnicos). Só entra o que existe.
function contextSection(i, contexto) {
  const raio = contexto?.raio || null, bairro = contexto?.bairro || null;
  const b = raio || bairro, e = contexto?.entorno;
  const int = v => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  const tiles = [
    b && present(b.populacao) && [raio ? 'Moradores em 1 km' : 'Moradores no bairro', int(b.populacao), raio ? 'raio do ponto · Censo IBGE Atualizado' : `${esc(b.nome)} · Censo IBGE Atualizado`],
    b && present(b.rendaMedia) && ['Renda média', `R$ ${int(b.rendaMedia)}`, 'do responsável pelo domicílio'],
    raio && bairro && present(bairro.populacao) ? ['Moradores no bairro', int(bairro.populacao), `${esc(bairro.nome)} · Censo IBGE Atualizado`]
      : b && present(b.domiciliosOcupados) && ['Domicílios ocupados', int(b.domiciliosOcupados), `${raio ? 'em 1 km' : 'no bairro'} · Censo IBGE Atualizado`],
    e && ['Comércio e serviços', int(e.total1000), 'mapeados a até 1 km'],
  ].filter(Boolean);
  if (!tiles.length) return '';
  return `<section class="context"><h3>Indicadores de Inteligência Territorial e Comercial</h3>
${tiles.length ? `<div class="context-grid">${tiles.map(([label, value, note]) => `<div><span class="small-label">${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('')}</div>` : ''}
</section>`;
}

// Equipamentos de apoio mais próximos (OpenStreetMap), na folha de complementos.
function infraSection(contexto) {
  const itens = (contexto?.entorno?.destaques || []).slice(0, 6);
  if (!itens.length) return '';
  return `<section class="infra"><h3>Infraestrutura Urbana e Equipamentos de Apoio no Entorno</h3>
<ul class="nearby">${itens.map(p => `<li><span>${esc(p.rotulo)}</span><strong>${esc(p.nome)}</strong><em>${Number(p.dist).toLocaleString('pt-BR')} m</em></li>`).join('')}</ul>
<p class="fine-print">Fonte: OpenStreetMap · distâncias em linha reta a partir do imóvel; mapeamento colaborativo.</p></section>`;
}

// Comércio, serviços e transporte em 1 km (OpenStreetMap): a mesma leitura da página
// "O que existe ao redor do ponto" do Flash de Mercado — tabela de transporte e composição em rosca.
function entornoSection(contexto) {
  const e = contexto?.entorno;
  if (!e || !e.total1000) return '';
  const int = v => Number(v || 0).toLocaleString('pt-BR');
  const cores = [G.COR.verde, G.COR.dourado, G.COR.verde2, '#6f8fa8', G.COR.areia, '#b58b7a'];
  const cats = (e.linhas || []).filter(l => l.r1000 > 0).sort((a, c) => c.r1000 - a.r1000);
  const fatias = cats.slice(0, 5).map((l, k) => ({ rotulo: l.rotulo.replace(/ \(.*\)/, ''), valor: l.r1000, cor: cores[k] }));
  const resto = cats.slice(5).reduce((n, l) => n + l.r1000, 0);
  if (resto) fatias.push({ rotulo: 'Demais categorias', valor: resto, cor: cores[5] });
  return `<section class="entorno1km"><h3>Comércio, serviços e transporte em 1 km</h3><div class="entorno1km-grid">
<div class="transporte-box"><table class="transporte"><thead><tr><th>Transporte</th><th>Até 1 km</th></tr></thead><tbody>${(e.transporte || []).map(l => `<tr><td>${esc(l.rotulo)}</td><td>${int(l.r1000)}</td></tr>`).join('')}</tbody></table></div>
${fatias.length > 1 ? `<figure class="composicao"><figcaption>Composição do comércio e serviços</figcaption>${G.rosca({ fatias, centro: { valor: int(e.total1000), titulo: 'estabelecimentos' }, largura: 400, altura: 170, descricao: 'Composição do comércio e serviços em 1 km' })}</figure>` : ''}
</div><p class="fine-print">Fonte: OpenStreetMap · mapeamento colaborativo: as contagens indicam o mínimo existente.</p></section>`;
}

// Concorrentes do segmento em 1 km (OpenStreetMap): só nas apresentações por segmento, na 2ª folha.
// `seg.concorrentes` é a fotografia gravada ao gerar/regenerar ({ total, itens: [{ nome, dist }] }); sem ela, a seção não aparece.
function concorrentesSection(seg) {
  const c = seg?.concorrentes;
  if (!c) return '';
  const lista = (c.itens || []).slice(0, 8);
  const total = Number(c.total) || 0;
  return `<section class="concorrentes"><h3>Concorrentes em 1 km · ${esc(seg.nome)}</h3>
<p class="concorrentes-resumo"><strong>${total.toLocaleString('pt-BR')}</strong> ${total === 1 ? 'concorrente mapeado' : 'concorrentes mapeados'} no raio de 1 km do imóvel${lista.length ? (total > lista.length ? ` · os ${lista.length} mais próximos:` : ':') : '.'}</p>
${lista.length ? `<ul class="nearby">${lista.map((p, n) => `<li><span>${String(n + 1).padStart(2, '0')}</span><strong>${esc(p.nome || 'Estabelecimento sem nome no mapa')}</strong><em>${Number(p.dist).toLocaleString('pt-BR')} m</em></li>`).join('')}</ul>` : ''}
<p class="fine-print">Fonte: OpenStreetMap · distâncias em linha reta a partir do imóvel; mapeamento colaborativo: a contagem indica o mínimo existente.</p></section>`;
}

// Ícones de traço (24×24) dos termos comerciais e das dimensões
const ICONES = {
  cdu: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 13h6M12 10l3 3-3 3"/>',
  aluguel: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>',
  iptu: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  condominio: '<path d="M5 21V4h9v17M14 9h5v12M3 21h18"/><path d="M8 8h3M8 12h3M8 16h3"/>',
  ponto: '<path d="M4 9l2-5h12l2 5"/><path d="M4 9h16v11H4z"/><path d="M9 20v-6h6v6"/>',
  venda: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  area: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h3M4 14h3M9 4v3M14 4v3"/>',
  altura: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  vagas: '<path d="M5 15v-4l2-5h10l2 5v4"/><path d="M4 15h16v4H4z"/><circle cx="8" cy="17" r=".8"/><circle cx="16" cy="17" r=".8"/>',
};
// Ícones de traço (24×24) dos tipos de documento técnico
const DOC_ICONES = {
  planta: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 12h7v9M10 12V3M14 7h4M14 10h4"/>',
  inteligencia: '<path d="M4 20h16"/><path d="M6 16l4-5 3 3 5-7"/><circle cx="18" cy="7" r="1.2"/>',
  rgi: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><circle cx="12" cy="10" r="3"/><path d="M9 16h6"/>',
  avcb: '<path d="M12 21c-4 0-6.5-2.6-6.5-6 0-3 2.5-5 3.5-7.5 1 1.5 2 2.5 2 4 1.5-1 2-3.5 2-6 2.5 2.5 5.5 5.5 5.5 9.5 0 3.4-2.5 6-6.5 6z"/>',
  convencao: '<path d="M4 5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v15a2 2 0 0 0-2-2H4z"/><path d="M20 5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v15a2 2 0 0 1 2-2h6z"/>',
  regimento: '<rect x="5" y="4" width="14" height="17" rx="1.5"/><path d="M9 3h6v3H9z"/><path d="M8.5 11l1.5 1.5L13 9.5M8.5 16l1.5 1.5L13 14.5M15 12h1M15 17h1"/>',
  iptu_doc: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M12 12v6M10 13.5h3a1.5 1.5 0 0 1 0 3h-3"/>',
  habite_se: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9 14.5l2 2 4-4"/>',
};
const docIcone = tipo => `<i class="doc-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${DOC_ICONES[tipo] || DOC_ICONES.regimento}</svg></i>`;
const icone = nome => `<i class="ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONES[nome]}</svg></i>`;
// [ícone, rótulo, subtítulo, valor] → cartão com ícone, rótulo e valor
const linhaFicha = ([ic, rotulo, sub, valor]) => `<li${rotulo === 'Área Útil' ? ' class="linha-util"' : ''}>${icone(ic)}<span class="rot"><b>${esc(rotulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><strong class="val">${esc(valor)}</strong></li>`;

function renderApresentacao(i, qrData, { completa = false, mapa = null, contexto = null, qrVisita = null, segmento = null } = {}) {
  // Apresentação por segmento: mesmo documento, com o código do imóvel + sufixo e a seção de concorrentes na 2ª folha
  const codigo = segmento?.codigo || i.codigo;
  const caminho = segmento ? `${apresentacao(i)}/segmento/${encodeURIComponent(segmento.sufixo)}` : apresentacao(i);
  const concorrentes = concorrentesSection(segmento);
  const sale = i.tipo === 'venda';
  const deal = { venda: 'Ativo comercial à venda', passagem_ponto: 'Passagem de ponto comercial' }[i.tipo] || 'Locação';
  const photos = (i.fotos || []).filter(f => f.arquivo);
  const docs = (i.documentos || []).filter(d => documentoPublico(d)).map(d => ({
    ...d, href: d.arquivo ? uploadUrl(d.arquivo) : safeUrl(d.url),
  })).filter(d => d.href);
  // Nome de arquivo de câmera/scanner ("IMG_0371.webp") não serve de título: usa o tipo, numerado quando se repete
  const generico = nome => !nome || /^(IMG|DSC\w*|PHOTO|SCAN|PXL|WhatsApp Image|Captura|Screenshot)[ _-]/i.test(nome) || /^[\w-]+\.(pdf|png|jpe?g|webp|dwg)$/i.test(nome);
  const porTipo = docs.reduce((m, d) => (m[d.tipo] = (m[d.tipo] || 0) + 1, m), {});
  const vistos = {};
  for (const d of docs) {
    vistos[d.tipo] = (vistos[d.tipo] || 0) + 1;
    d.generico = generico(d.nome);
    d.titulo = d.generico ? `${labels[d.tipo]}${porTipo[d.tipo] > 1 ? ` ${vistos[d.tipo]}` : ''}` : d.nome;
  }
  const completeCost = [i.aluguel, i.condominio, i.iptu].every(present);
  const cost = completeCost ? [i.aluguel, i.condominio, i.iptu]
    .reduce((sum, value) => sum.plus(String(value)), new Prisma.Decimal(0)).toString() : null;
  const date = new Date(i.atualizadoEm || i.criadoEm);
  const updated = Number.isNaN(date.getTime()) ? 'Data não informada' : date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const subtitle = [i.bairro, [i.cidade, i.uf].filter(Boolean).join(' / '), i.cep ? `CEP ${i.cep}` : ''].filter(Boolean).join(' · ');
  const termos = [
    ...(present(i.cdu) ? [['cdu', 'CDU', 'Direito de uso · CAPEX', money(i.cdu)]] : []),
    sale ? ['venda', 'Valor de venda', '', money(i.precoVenda)] : ['aluguel', 'Aluguel', 'Mensal', money(i.aluguel)],
    ['iptu', 'IPTU / Cota', String(new Date().getFullYear()), money(i.iptu)],
    ['condominio', 'Condomínio', 'Mensal', money(i.condominio)],
    ...(present(i.valorPonto) ? [['ponto', 'Passagem de ponto', 'Valor do ponto', money(i.valorPonto)]] : []),
  ];
  const areas = (i.areas || []).map(a => ['area', a.nome, '', measure(a.area)]);
  const terreno = ['terreno', 'terreno_galpao'].includes(i.categoria);
  const dimensions = [...(terreno ? [
    ['area', 'Área total do lote original', '', measure(i.areaLoteOriginal ?? i.areaTotal)],
    ['area', 'Área de recuo', '', measure(i.areaRecuo)],
    ['area', 'Área remanescente', '', measure(present(i.areaTotal) && present(i.areaRecuo) ? Math.round((Number(i.areaTotal) - Number(i.areaRecuo))*100)/100 : null)],
    ['area', 'Área edificada', '', measure(i.areaConstruida)],
    ['ponto', 'Largura', '', measure(i.medidasTerreno ? JSON.parse(i.medidasTerreno).largura ?? i.frenteImovel : i.frenteImovel, 'm')],
    ['area', 'Profundidade', '', measure(i.profundidade, 'm')],
    ['area', 'Perímetro', '', measure(i.perimetro, 'm')],
    ...(i.categoria === 'terreno_galpao' ? [['area', 'Área Útil', '', measure(i.areaUtil)]] : [])] : [['area', 'Área Útil', '', measure(i.areaUtil)]]),
    ...(areas.length ? areas : [['area', 'Piso / área de venda', '', measure(i.pisoAreaVenda)], ['area', 'Jirau', '', measure(i.jirau)], ['area', 'Mezanino', '', measure(i.mezanino)]]),
    ...(terreno ? [] : [['ponto', 'Frente de loja', '', measure(i.frenteImovel, 'mts')]]), ['altura', 'Pé-direito loja', '', measure(i.peDireito, 'mts')], ...(present(i.vagas) ? [['vagas', 'Vagas', 'Estacionamento', String(i.vagas)]] : [])]
    // Medida não cadastrada não vira linha vazia (a ABL aparece só no destaque da primeira folha)
    .filter(([, , , value]) => value !== 'Não informada');
  const base = sale ? i.precoVenda : i.aluguel;
  const porM2 = present(base) && Number(i.areaTotal) > 0 ? money(Number(base) / Number(i.areaTotal)) : null;
  const context = contextSection(i, contexto);
  const infra = infraSection(contexto);
  const entorno1km = entornoSection(contexto);
  const timbre = '<span class="spine" aria-hidden="true">Prospecção Brasil · Retail &amp; Real Estate · CJ 8762 / RJ</span><img class="sheet-mark" src="/images/monograma-pb.png" alt="" aria-hidden="true">';
  const header = `<header class="document-header banner slim"><a href="https://prospeccaobrasil.com.br" aria-label="Prospecção Brasil"><img class="logo" src="/images/logo-wide.png" alt="Prospecção Brasil - Retail & Real Estate"></a><div class="reference"><span>Apresentação comercial</span><strong>${esc(codigo)}</strong></div></header>`;
  const headerFirst = `<header class="document-header banner"><a href="https://prospeccaobrasil.com.br" aria-label="Prospecção Brasil"><img class="logo" src="/images/logo-wide.png" alt="Prospecção Brasil - Retail & Real Estate"></a><div class="header-right"><div class="reference"><span>Apresentação comercial</span><strong>${esc(codigo)}</strong></div><a class="qr" href="${esc(locationUrl(i))}" target="_blank" rel="noopener noreferrer"><img src="${esc(qrData)}" alt="QR code para abrir a localização do imóvel"><span>Ver localização ↗</span></a></div></header>`;
  const hasDetails = Boolean(i.observacoes?.trim() || context || infra || entorno1km || concorrentes);
  const footer = `<footer class="document-footer band"><div><strong>Prospecção Brasil</strong><span>Retail & Real Estate · CJ 8762 / RJ</span></div><div><span>Atualizado em ${esc(updated)}</span><span>${esc(codigo)} · prospeccaobrasil.com.br</span></div></footer>`;
  const visita = (cls = '') => `<section class="contact ${cls}"><div><span class="small-label">Conheça o imóvel</span><h2>Agende uma visita.</h2><p>Luiz Claudio P. · <a href="https://wa.me/5521998423232">(21) 9 9842-3232</a></p><a class="email" href="mailto:comercial@prospeccaobrasil.com.br">comercial@prospeccaobrasil.com.br</a><p class="fine-print">Visitas mediante agendamento prévio.</p>${qrVisita && cls === '' ? `<a class="qr-visita" href="${esc(whatsappUrl(i))}" target="_blank" rel="noopener noreferrer"><img src="${esc(qrVisita)}" alt="QR code para falar no WhatsApp sobre o imóvel"><span>Falar no WhatsApp</span></a>` : ''}</div></section>`;
  const footerBand = `<footer class="document-footer band"><div><strong>Prospecção Brasil</strong><span>Retail & Real Estate · CJ 8762 / RJ</span></div><div><span>Atualizado em ${esc(updated)}</span><span>${esc(codigo)} · prospeccaobrasil.com.br</span></div></footer>`;
  const title = i.titulo || address(i);
  const descricao = i.descricao?.trim() || '';
  const documentos = docs.length ? `<section class="documents"><h3>Documentos técnicos para consulta</h3><p class="fine-print digital-only">Toque ou clique em um documento para abri-lo em uma nova aba. Reunimos aqui os arquivos liberados para a sua análise.</p><p class="fine-print print-only">No PDF, clique no documento para abri-lo. Na versão impressa, solicite os arquivos à nossa equipe comercial.</p><ul class="doc-grid" style="--docs:${Math.min(docs.length, 7)}">${docs.map((d, n) => `<li class="${n > 6 ? 'digital-only' : ''}"><a href="${esc(d.href)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${esc(d.titulo)} em uma nova aba">${docIcone(d.tipo)}<strong>${esc(d.titulo)}</strong>${d.generico ? '' : `<small>${esc(labels[d.tipo])}</small>`}<span class="doc-abrir digital-only" aria-hidden="true">Abrir ↗</span></a></li>`).join('')}</ul>${docs.length > 7 ? '<p class="print-only fine-print">Seleção de documentos. Consulte a versão digital para ver todos.</p>' : ''}</section>` : '';
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(codigo)} - Apresentação comercial</title><style>${styles}</style></head><body class="${completa ? 'complete' : 'compact'}">
<nav class="toolbar" aria-label="Ações da apresentação"><div><strong>Apresentação do imóvel</strong><span>Documento A4 · pronto para compartilhar</span></div>${hasDetails ? `<a href="?formato=${completa ? 'resumo' : 'completa'}">${completa ? 'Ver só o resumo · 1 folha' : 'Ver completa · 2 folhas'}</a>` : ''}<a class="toolbar-pdf" href="${caminho}/pdf${completa ? '' : '?formato=resumo'}" target="_blank" rel="noopener">Imprimir / Baixar PDF</a></nav>
<main><article class="sheet" aria-label="Ficha comercial">${timbre}${headerFirst}
<section class="intro"><div class="eyebrow">${esc(categories[i.categoria] || 'Imóvel comercial')} <span>/</span> ${deal} <span class="status">${esc(statuses[i.status] || 'Status sob consulta')}</span></div><h1 class="digital-only">${esc(title)}</h1><h1 class="print-only">${esc(title.slice(0,160))}${title.length > 160 ? '…' : ''}</h1>${descricao ? `<p class="lead digital-only">${esc(descricao)}</p><p class="lead print-only">${esc(descricao.slice(0, 320))}${descricao.length > 320 ? '… Descrição completa na versão digital.' : ''}</p>` : ''}${i.titulo ? `<p class="street">${esc(address(i))}</p>` : ''}<p class="location">${esc(subtitle)}</p></section>
<div class="hero-row${mapa ? ' has-map' : ''}"><figure class="hero">${photos[0] ? `${photos.length > 1 ? `<button type="button" class="hero-open" data-foto="0" aria-label="Ver as ${photos.length} fotos do imóvel">` : ''}<img src="${esc(uploadUrl(photos[0].arquivo))}" alt="${esc(photos[0].legenda || `Foto do imóvel ${i.codigo}`)}" loading="eager">${photos.length > 1 ? `<span class="hero-count digital-only">1 / ${photos.length} · ver fotos</span></button>` : ''}` : '<div class="no-photo"><span>PROSPECÇÃO BRASIL</span><strong>Fotografia não cadastrada</strong><p>Solicite imagens à nossa equipe comercial.</p></div>'}<figcaption>${photos[0] ? '01 / Imagem cadastrada do imóvel' : 'Imagens sob consulta'}<span>${esc(i.codigo)}</span></figcaption></figure>${mapa ? mapFigure(i, mapa) : ''}</div>
<div class="painel"><section class="highlights${porM2 ? ' three' : ''}" aria-label="Informações principais"><div>${sale ? '<span class="small-label">Valor de venda</span>' : '<span class="small-label">OPEX</span><span class="card-name">Custo total de ocupação</span>'}<strong>${money(sale ? i.precoVenda : cost)}</strong><small>${sale ? 'Condições de negociação sob consulta' : completeCost ? 'Aluguel + condomínio + IPTU/cota*' : 'Há valores pendentes de confirmação'}</small></div>${porM2 ? `<div class="por-m2"><span class="small-label">${sale ? 'Valor por m²' : 'Aluguel por m²'}</span><span class="card-name">${sale ? 'Venda por metro quadrado' : 'Locação por metro quadrado'}</span><strong>${porM2}</strong><small>${terreno ? 'Valor ÷ área do terreno' : sale ? 'Valor de venda ÷ ABL' : 'Aluguel ÷ ABL, sem encargos'}</small></div>` : ''}<div><span class="small-label">${terreno ? 'Terreno' : 'ABL'}</span><span class="card-name">${terreno ? 'Área total' : 'Área bruta locável'}</span>${terreno ? '' : '<span class="card-name">Área privativa</span>'}<strong>${measure(i.areaTotal)}</strong><small${!terreno && present(i.areaUtil) ? ' class="area-util"' : ''}>${!terreno && present(i.areaUtil) ? `Área Útil: ${measure(i.areaUtil)}` : 'Conforme cadastro do imóvel'}</small></div></section>
<div class="ficha"><section class="bloco"><h2 class="caixa">Termos comerciais</h2><ul class="linhas">${termos.map(linhaFicha).join('')}</ul>${i.periodoContrato ? `<p class="contract">Prazo de contrato: ${esc(i.periodoContrato)}</p>` : ''}</section><section class="bloco"><h2 class="caixa">Dimensões</h2><ul class="linhas">${dimensions.map(linhaFicha).join('')}</ul></section></div></div>
${visita(hasDetails ? 'visit-resumo' : '')}
<p class="disclaimer">${sale ? 'Encargos apresentados conforme cadastro.' : '* Composição conforme valores cadastrados. Confirmar a periodicidade da cota de IPTU.'} CDU não integra o total mensal. Valores ausentes permanecem sob consulta.<br>Disponibilidade e condições sujeitas a confirmação. Esta apresentação não substitui a documentação técnica do imóvel.</p>
${documentos ? `<div class="first-foot">${documentos}${footer}</div>` : footer}</article>
${hasDetails ? `<article class="sheet details" aria-label="Informações complementares">${timbre}${header}<div class="section-intro"><span class="eyebrow">Informações complementares</span><p>${esc(subtitle)}</p></div>
${infra}
${entorno1km}
${context}
${concorrentes}
${i.observacoes?.trim() ? `<section class="observacoes"><h3>Observações</h3><p class="digital-only">${esc(i.observacoes.trim())}</p><p class="print-only">${esc(i.observacoes.trim().slice(0, 250))}${i.observacoes.trim().length > 250 ? '… Consulte a versão digital para o texto completo.' : ''}</p></section>` : ''}
${visita()}
${footerBand}</article>` : ''}
</main>${photos.length > 1 ? `<div class="viewer" hidden role="dialog" aria-modal="true" aria-label="Fotos do imóvel"><button type="button" class="viewer-close" aria-label="Fechar">×</button><button type="button" class="viewer-nav prev" aria-label="Foto anterior">‹</button><figure><img alt=""><figcaption></figcaption></figure><button type="button" class="viewer-nav next" aria-label="Próxima foto">›</button></div>
<script>(function(){var fotos=${JSON.stringify(photos.map((f, n) => ({ src: uploadUrl(f.arquivo), legenda: f.legenda || `Foto ${n + 1}` }))).replace(/</g, '\\u003c')};var v=document.querySelector('.viewer'),img=v.querySelector('img'),cap=v.querySelector('figcaption'),atual=0,antes;
function mostrar(n){atual=(n+fotos.length)%fotos.length;img.src=fotos[atual].src;img.alt=fotos[atual].legenda;cap.textContent=(atual+1)+' / '+fotos.length+' · '+fotos[atual].legenda;}
function abrir(n){antes=document.activeElement;v.hidden=false;document.body.style.overflow='hidden';mostrar(n);v.querySelector('.viewer-close').focus();}
function fechar(){v.hidden=true;document.body.style.overflow='';if(antes)antes.focus();}
document.querySelectorAll('[data-foto]').forEach(function(b){b.addEventListener('click',function(){abrir(Number(b.dataset.foto));});});
v.querySelector('.prev').onclick=function(){mostrar(atual-1);};v.querySelector('.next').onclick=function(){mostrar(atual+1);};v.querySelector('.viewer-close').onclick=fechar;
v.addEventListener('click',function(e){if(e.target===v)fechar();});
document.addEventListener('keydown',function(e){if(v.hidden)return;if(e.key==='Escape')fechar();if(e.key==='ArrowLeft')mostrar(atual-1);if(e.key==='ArrowRight')mostrar(atual+1);});})();</script>` : ''}<p class="print-help">O botão “Imprimir / Baixar PDF” gera o documento em A4 exato, uma folha por página, pronto para imprimir em qualquer navegador ou impressora.</p>
</body></html>`;
}
// Página pública só com as fotos do imóvel, para compartilhar no lugar de uma pasta externa.
function renderGaleria(i) {
  const photos = (i.fotos || []).filter(f => f.arquivo);
  const title = i.titulo || address(i);
  const place = [i.bairro, [i.cidade, i.uf].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(i.codigo)} - Fotos</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;background:#f6f4ee;color:#153c34}
header{padding:28px 20px 8px;max-width:1180px;margin:0 auto}header span{font-size:11px;letter-spacing:1.6px;font-weight:700;color:#a27d42}
h1{margin:6px 0 4px;font-size:24px}header p{margin:0;color:#60726a;font-size:13px}header a{color:#153c34;font-size:13px}
main{max-width:1180px;margin:0 auto;padding:16px 20px 40px;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
figure{margin:0;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e3e1d6}figure a{display:block}
img{display:block;width:100%;height:230px;object-fit:cover}figcaption{padding:9px 12px;font-size:12px;color:#60726a}
.empty{grid-column:1/-1;text-align:center;color:#60726a;padding:60px 0}footer{text-align:center;font-size:11px;color:#8d9a92;padding:0 0 28px}
</style></head><body>
<header><span>PROSPECÇÃO BRASIL · ${esc(i.codigo)}</span><h1>${esc(title)}</h1><p>${esc(place)} · ${photos.length} ${photos.length === 1 ? 'foto' : 'fotos'} · <a href="${apresentacao(i)}">Ver apresentação do imóvel</a></p></header>
<main>${photos.length ? photos.map((f, n) => `<figure><a href="${esc(uploadUrl(f.arquivo))}" target="_blank" rel="noopener"><img src="${esc(uploadUrl(f.arquivo))}" alt="${esc(f.legenda || `Foto ${n + 1} do imóvel ${i.codigo}`)}" loading="${n < 6 ? 'eager' : 'lazy'}"></a>${f.legenda ? `<figcaption>${esc(f.legenda)}</figcaption>` : ''}</figure>`).join('') : '<p class="empty">Este imóvel ainda não tem fotos publicadas.</p>'}</main>
<footer>Prospecção Brasil · Retail &amp; Real Estate · prospeccaobrasil.com.br</footer></body></html>`;
}

module.exports = { renderApresentacao, renderGaleria, locationUrl, whatsappUrl };
