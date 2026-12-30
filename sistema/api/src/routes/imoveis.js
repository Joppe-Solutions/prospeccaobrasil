const { grupo, filtroGrupo, chave, apresentacao } = require('../lib/ativos');
const { SEGMENTOS, porChave, codigoSegmento } = require('../lib/segmentos');
const { concorrentes: consultarConcorrentes } = require('../services/entorno');
const express = require('express');
const mapas = require('../services/mapas');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const auth = require('../middleware/auth');
const { requireRole } = auth;
const asyncHandler = require('../middleware/async');
const { gerarAnalise } = require('../services/inteligencia');
const { fail, urlHttp } = require('../lib/validar');
const { aquecerLocalizacao } = require('../services/aquecer');
const { premissasDoCliente } = require('../lib/compatibilidade');

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
const DWG_MIME = new Set(['application/acad', 'application/x-acad', 'application/x-dwg', 'application/dwg', 'image/vnd.dwg', 'image/x-dwg']);

const IMOVEL_FIELDS = [
  'medidasTerreno', 'vagas', 'acessibilidade', 'infraestrutura', 'restricoesUso', 'luvas', 'valorPonto', 'carenciaMeses', 'codigo', 'titulo', 'tipo', 'categoria', 'status', 'endereco', 'numero', 'complemento',
  'bairro', 'cidade', 'uf', 'cep', 'latitude', 'longitude',
  'profundidade', 'perimetro', 'areaRecuo', 'areaConstruida', 'areaLoteOriginal', 'areaTotal', 'areaUtil', 'pisoAreaVenda', 'jirau', 'mezanino', 'peDireito',
  'frenteImovel', 'cdu', 'aluguel', 'condominio', 'iptu', 'precoVenda',
  'periodoContrato', 'proprietario', 'telProprietario', 'proprietarioId', 'operadorId', 'parceiroId',
  'googleMapsUrl', 'googleDriveUrl', 'descricao', 'observacoes',
];
const NUM_FIELDS = new Set([
  'vagas', 'luvas', 'valorPonto', 'carenciaMeses',
  'profundidade', 'perimetro', 'areaRecuo', 'areaConstruida', 'areaLoteOriginal', 'areaTotal', 'areaUtil', 'pisoAreaVenda', 'jirau', 'mezanino', 'peDireito',
  'frenteImovel', 'cdu', 'aluguel', 'condominio', 'iptu', 'precoVenda',
  'latitude', 'longitude',
]);
const ID_FIELDS = new Set(['proprietarioId', 'operadorId', 'parceiroId']);
const INT_FIELDS = new Set(['vagas', 'carenciaMeses']);
const ENUMS = {
  tipo: ['locacao', 'venda', 'passagem_ponto'],
  categoria: ['loja', 'predio', 'terreno', 'terreno_galpao', 'outro'],
  status: ['disponivel', 'em_analise', 'concluido', 'inativo'],
};
const URL_FIELDS = new Set(['googleMapsUrl', 'googleDriveUrl']);
const semAcento = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const OBRIGATORIOS = ['endereco', 'cidade'];
const DOC_TIPOS = ['planta', 'dwg', 'inteligencia', 'pre_analise', 'rgi', 'habite_se', 'avcb', 'convencao', 'regimento', 'iptu_doc', 'doc_locatario', 'outro'];

module.exports = (prisma, tipoAtivo) => {
  const r = express.Router();
  const uploadDir = path.join(__dirname, '..', '..', 'uploads');
  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
      },
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ALLOWED_MIME.has(file.mimetype) && ALLOWED_EXT.has(ext)) return cb(null, true);
      // DWG: só como documento do imóvel. Navegadores o enviam como octet-stream ou com tipos próprios do AutoCAD.
      if (ext === '.dwg' && req.path.endsWith('/documentos') && (!file.mimetype || file.mimetype === 'application/octet-stream' || DWG_MIME.has(file.mimetype))) return cb(null, true);
      cb(new Error('Tipo de arquivo não permitido. Use JPEG, PNG, WebP ou PDF (DWG apenas em documentos).'));
    },
  });

  const num = (v) => (v === '' || v === undefined || v === null ? null : Number(v));
  const pickImovel = (body = {}) => {
    const d = {};
    for (const k of IMOVEL_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(body, k)) continue;
      let v = body[k];
      if (ID_FIELDS.has(k)) {
        v = num(v);
        if (v !== null && (!Number.isSafeInteger(v) || v < 1)) fail(`Vínculo inválido: ${k}`);
      } else if (NUM_FIELDS.has(k)) {
        v = num(v);
        const coordenada = k === 'latitude' || k === 'longitude';
        if (v !== null && (!Number.isFinite(v) || (!coordenada && v < 0) || (INT_FIELDS.has(k) && !Number.isSafeInteger(v)))) fail(`Valor inválido: ${k}`);
        if (k === 'latitude' && v !== null && Math.abs(v) > 90) fail('Latitude inválida (use valores entre -90 e 90)');
        if (k === 'longitude' && v !== null && Math.abs(v) > 180) fail('Longitude inválida (use valores entre -180 e 180)');
      } else {
        if (v !== null && typeof v !== 'string') fail(`Texto inválido: ${k}`);
        v = typeof v === 'string' ? v.trim() : v;
        if (ENUMS[k]) {
          // categoria é opcional; tipo e status não
          if (!v && k === 'categoria') v = null;
          else if (!ENUMS[k].includes(v)) fail(`Opção inválida: ${k}`);
        } else if (URL_FIELDS.has(k)) v = urlHttp(v);
        else if (OBRIGATORIOS.includes(k) && !v) fail('Endereço e cidade são obrigatórios');
        else if (v === '' && k !== 'codigo') v = null;
      }
      d[k] = v;
    }
    // Latitude e longitude andam juntas: uma sem a outra não localiza nada
    if (('latitude' in d || 'longitude' in d) && (d.latitude == null) !== (d.longitude == null)) fail('Informe latitude e longitude juntas');
    return d;
  };
  const validarCadastro = async (d, atual = {}) => {
    const item = { ...atual, ...d };
    if (grupo(item.categoria) !== tipoAtivo) fail('Categoria incompatível com o cadastro.');
    if (atual.id && d.codigo === '') fail('Informe o código do ativo.');
    if (['.', '..'].includes(d.codigo)) fail('Código inválido.');
    if (tipoAtivo === 'terrenos') {
      if (item.categoria === 'terreno') d.areaUtil = null;
      if (item.medidasTerreno) {
        let medidas;
        try { medidas = JSON.parse(item.medidasTerreno); } catch { fail('Medidas inválidas'); }
        if (!medidas || typeof medidas !== 'object') fail('Medidas inválidas');
        if ('profundidade' in d) medidas.profundidade = d.profundidade;
        if ('frenteImovel' in d && !('medidasTerreno' in d)) medidas.largura = d.frenteImovel;
        d.frenteImovel = Number(medidas.largura);
        d.profundidade = Number(medidas.profundidade);
        d.medidasTerreno = JSON.stringify(medidas);
        const resultado = (await import('../lib/terreno.mjs')).calcularTerreno(medidas);
        if (resultado.erro) fail(resultado.erro);
        Object.assign(d, resultado);
      } else if (item.areaTotal != null && Number(item.areaRecuo) > Number(item.areaTotal)) fail('O recuo excede a área total');
    } else if (item.areaLoteOriginal != null || item.areaConstruida != null || item.profundidade != null || item.medidasTerreno || item.areaRecuo != null || item.perimetro != null) {
      Object.assign(d, { areaLoteOriginal: null, areaConstruida: null, profundidade: null, medidasTerreno: null, areaRecuo: null, perimetro: null });
    }
    for (const [campo, papel, rotulo] of [['proprietarioId', 'proprietario', 'Proprietário'], ['operadorId', 'operador', 'Operador do ponto']]) {
      if (d[campo] == null) continue;
      const p = await prisma.proprietario.findUnique({ where: { id: d[campo] }, select: { papel: true } });
      if (!p) fail(`${rotulo} não encontrado`);
      if (p.papel !== papel) fail(`${rotulo} inválido: o cadastro escolhido é de outro papel`);
    }
  };
  // Composição de áreas: [{ nome, area }]. Linhas totalmente vazias são ignoradas.
  const pickAreas = (body = {}) => {
    if (!Object.prototype.hasOwnProperty.call(body, 'areas')) return undefined;
    if (!Array.isArray(body.areas) || body.areas.length > 30) fail('Áreas inválidas');
    return body.areas
      .filter((a) => a && (String(a.nome ?? '').trim() || num(a.area) !== null))
      .map((a, ordem) => {
        const nome = String(a.nome ?? '').trim();
        const area = num(a.area);
        if (!nome || nome.length > 60) fail('Informe o nome de cada área (até 60 caracteres)');
        if (area === null || !Number.isFinite(area) || area < 0) fail(`Informe a metragem de "${nome}"`);
        return { nome, area, ordem };
      });
  };
  // Mantém as colunas antigas (usadas pelo Flash de Mercado) coerentes com a composição
  const legadoDasAreas = (areas) => {
    const soma = (re) => areas.filter((a) => re.test(semAcento(a.nome))).reduce((n, a) => n + a.area, 0) || null;
    return { pisoAreaVenda: soma(/venda/), jirau: soma(/jirau/), mezanino: soma(/mezanino/) };
  };
  // Link do Google Maps gerado pelo endereço; um link colado manualmente (legado) é preservado
  const MAPS_AUTO = 'https://www.google.com/maps/search/?api=1&query=';
  const comMapa = (d, atual = {}) => {
    const i = { ...atual, ...d };
    const link = i.googleMapsUrl;
    if (link && !link.startsWith(MAPS_AUTO)) return d;
    // Coordenadas exatas (copiadas do Google Maps) valem mais que o endereço digitado
    if (i.latitude != null && i.longitude != null) return { ...d, googleMapsUrl: MAPS_AUTO + encodeURIComponent(`${Number(i.latitude)},${Number(i.longitude)}`) };
    const logradouro = [i.endereco, i.numero].filter(Boolean).join(', ');
    const consulta = [logradouro, i.bairro, i.cidade, i.uf, i.cep].filter(Boolean).join(', ');
    return { ...d, googleMapsUrl: consulta ? MAPS_AUTO + encodeURIComponent(consulta) : null };
  };
  const AREAS = { areas: { orderBy: { ordem: 'asc' } } };

  // Apresentações por segmento: o que a tela precisa (código com sufixo, link público e total de concorrentes)
  const resumoSegmento = (imovel, a) => {
    const seg = porChave(a.segmento);
    let foto = null;
    try { foto = a.concorrentes ? JSON.parse(a.concorrentes) : null; } catch { foto = null; }
    return {
      id: a.id, segmento: a.segmento, nome: seg?.nome || a.segmento, sufixo: seg?.sufixo || '', ordem: seg ? SEGMENTOS.indexOf(seg) : 999,
      codigo: seg ? codigoSegmento(imovel, seg) : imovel.codigo,
      url: seg ? `${apresentacao(imovel)}/segmento/${seg.sufixo}` : apresentacao(imovel),
      concorrentes: foto ? { total: foto.total, consultadoEm: foto.consultadoEm } : null,
      geradoEm: a.geradoEm,
    };
  };
  // Fotografia dos concorrentes em 1 km. A consulta ao OpenStreetMap pode demorar: passado 1 min, a apresentação
  // sai sem a seção (a consulta segue e fica em cache; "Regenerar" a inclui depois).
  const fotografarConcorrentes = async (imovel, seg, opcoes) => {
    const espera = new Promise((resolve) => setTimeout(resolve, 60000, null));
    const consulta = (async () => consultarConcorrentes(await mapas.geocode(imovel), seg, opcoes))().catch(() => null);
    const foto = await Promise.race([consulta, espera]);
    return foto ? JSON.stringify(foto) : null;
  };
  const segmentoOu400 = (chaveSegmento) => porChave(chaveSegmento) || fail('Segmento inválido');

  const imovelOu404 = async (id) => (await prisma.imovel.findUnique({ where: { id }, select: { id: true } })) || fail('Imóvel não encontrado', 404);

  r.use(auth);
  r.param('codigo', asyncHandler(async (req, res, next) => {
    const registro = await prisma.imovel.findUnique({ where: chave(tipoAtivo, req.params.codigo), select: { id: true } });
    if (!registro) return res.status(404).json({ error: 'Registro não encontrado' });
    req.ativoId = registro.id;
    next();
  }));

  r.get('/', asyncHandler(async (req, res) => {
    const { q, status, tipo, cidade, categoria } = req.query;
    const where = tipoAtivo ? { AND: [filtroGrupo(tipoAtivo)] } : {};
    if (status) where.status = status;
    if (tipo) where.tipo = tipo;
    if (categoria) where.categoria = categoria;
    if (cidade) where.cidade = { contains: cidade };
    if (q) where.OR = [
      { codigo: { contains: q } }, { endereco: { contains: q } },
      { bairro: { contains: q } }, { titulo: { contains: q } }, { cidade: { contains: q } },
    ];
    const query = {
      where,
      include: {
        fotos: { where: { principal: true }, take: 1 },
        proprietarioRel: { select: { id: true, nome: true } },
        operador: { select: { id: true, nome: true } },
        parceiro: { select: { id: true, nome: true } },
        documentos: { select: { tipo: true } },
        _count: { select: { fotos: true, documentos: true } },
      },
    };
    const items = await prisma.imovel.findMany(query);
    items.sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true, sensitivity: 'base' }));
    const { pagina, porPagina } = req.query;
    if (!pagina && !porPagina) return res.json(items);
    const page = Math.max(1, +pagina || 1);
    const per = Math.min(200, Math.max(1, +porPagina || 25));
    res.json({ items: items.slice((page - 1) * per, page * per), total: items.length, pagina: page, paginas: Math.ceil(items.length / per) });
  }));

  // Localiza um endereço ainda não salvo (mapa do formulário): o usuário confere e ajusta o marcador
  if (!tipoAtivo) return r;
  r.get('/mapa/localizar', asyncHandler(async (req, res) => {
    const texto = (k, max = 160) => String(req.query[k] ?? '').trim().slice(0, max);
    const alvo = { endereco: texto('endereco'), numero: texto('numero', 20), bairro: texto('bairro', 80), cidade: texto('cidade', 80), uf: texto('uf', 2) };
    if (!alvo.endereco || !alvo.cidade) return res.status(400).json({ error: 'Informe endereço e cidade' });
    const geo = await mapas.geocode(alvo);
    if (!geo) return res.status(404).json({ error: 'Endereço não encontrado no mapa. Marque o ponto manualmente.' });
    res.json(geo);
  }));

  r.get('/:codigo', asyncHandler(async (req, res) => {
    const i = await prisma.imovel.findUnique({
      where: { id: req.ativoId },
      include: {
        fotos: { orderBy: [{ principal: 'desc' }, { ordem: 'asc' }] },
        ...AREAS,
        documentos: { orderBy: [{ ordem: 'asc' }, { id: 'asc' }] },
        analises: { orderBy: { criadoEm: 'desc' }, take: 5 },
        apresentacoesSegmento: true,
        oportunidades: { include: { empresa: true }, orderBy: { criadoEm: 'desc' } },
        // despesas são financeiras: só admin recebe no payload
        ...(req.user.role === 'admin' ? { despesas: { orderBy: { criadoEm: 'desc' } } } : {}),
        proprietarioRel: true,
        operador: true,
        parceiro: true,
      },
    });
    if (!i) return res.status(404).json({ error: 'Não encontrado' });
    i.apresentacoesSegmento = i.apresentacoesSegmento.map((a) => resumoSegmento(i, a)).sort((a, b) => a.ordem - b.ordem);
    res.json(i);
  }));

  // Clientes ativos cujas premissas batem com o imóvel e que ainda não receberam a apresentação dele.
  // Imóvel concluído ou inativo não gera sugestão.
  r.get('/:codigo/clientes-compativeis', asyncHandler(async (req, res) => {
    const imovel = await prisma.imovel.findUnique({
      where: { id: req.ativoId },
      select: { status: true, bairro: true, cidade: true, areaTotal: true, areaUtil: true, oportunidades: { select: { empresaId: true } } },
    });
    if (!imovel) return res.status(404).json({ error: 'Imóvel não encontrado' });
    if (!['disponivel', 'em_analise'].includes(imovel.status)) return res.json({ compativeis: 0, parciais: 0, clientes: [] });
    const apresentados = new Set(imovel.oportunidades.map((o) => o.empresaId));
    const empresas = await prisma.empresa.findMany({
      where: { status: { not: 'inativo' } },
      select: { id: true, nome: true, regioesInteresse: true, areaMinima: true, areaMaxima: true },
    });
    const clientes = empresas
      .filter((e) => !apresentados.has(e.id))
      .map((e) => ({ id: e.id, nome: e.nome, ...premissasDoCliente(e, imovel) }))
      .filter((c) => ['compativel', 'parcial'].includes(c.nivel))
      .sort((a, b) => (a.nivel === b.nivel ? a.nome.localeCompare(b.nome, 'pt-BR') : a.nivel === 'compativel' ? -1 : 1));
    res.json({
      compativeis: clientes.filter((c) => c.nivel === 'compativel').length,
      parciais: clientes.filter((c) => c.nivel === 'parcial').length,
      clientes,
    });
  }));

  let seqInit;
  const proximoCodigo = async () => {
    // Inicializa a sequência no maior sufixo numérico existente (uma vez por processo)
    if (!seqInit) seqInit = (async () => {
      const codigos = await prisma.imovel.findMany({ select: { codigo: true } });
      const max = codigos.reduce((m, c) => {
        const mm = /^PB-(\d+)$/.exec(c.codigo || '');
        return mm && +mm[1] < 2147483647 ? Math.max(m, +mm[1]) : m;
      }, 0);
      await prisma.sequencia.upsert({
        where: { nome: 'imovel' },
        create: { nome: 'imovel', valor: max },
        update: {},
      });
    })();
    await seqInit;
    // Incremento atômico no banco — imune a concorrência, exclusões e 999→1000
    const atual = await prisma.sequencia.update({
      where: { nome: 'imovel' },
      data: { valor: { increment: 1 } },
    });
    return `PB-${String(atual.valor).padStart(3, '0')}`;
  };

  r.post('/', asyncHandler(async (req, res) => {
    const areas = pickAreas(req.body);
    const d = comMapa({ ...pickImovel(req.body), ...(areas ? legadoDasAreas(areas) : {}) });
    if (tipoAtivo === 'terrenos' && !d.categoria) d.categoria = 'terreno';
    await validarCadastro(d);
    if (!d.endereco || !d.cidade) return res.status(400).json({ error: 'Endereço e cidade são obrigatórios' });
    if (areas?.length) d.areas = { create: areas };

    if (d.codigo) {
      // Código explícito: duplicado é conflito, nunca substituído silenciosamente
      try {
        const criado = await prisma.imovel.create({ data: d, include: AREAS });
        // Código manual acima da sequência a reposiciona (PB-999 manual → próximo é PB-1000+)
        const mm = /^PB-(\d+)$/.exec(d.codigo);
        if (mm && +mm[1] < 2147483647) {
          await prisma.sequencia.updateMany({
            where: { nome: 'imovel', valor: { lt: +mm[1] } },
            data: { valor: +mm[1] },
          });
        }
        aquecerLocalizacao(criado);
        return res.json(criado);
      } catch (e) {
        if (e.code === 'P2002') return res.status(409).json({ error: `Código ${d.codigo} já existe` });
        throw e;
      }
    }

    for (let tentativa = 0; tentativa < 5; tentativa++) {
      d.codigo = await proximoCodigo();
      try {
        const novo = await prisma.imovel.create({ data: d, include: AREAS });
        aquecerLocalizacao(novo);
        return res.json(novo);
      } catch (e) {
        if (e.code === 'P2002' && tentativa < 4) continue; // código manual à frente da sequência
        if (e.code === 'P2002') return res.status(409).json({ error: 'Conflito ao gerar código. Tente novamente.' });
        throw e;
      }
    }
  }));

  r.put('/:codigo', asyncHandler(async (req, res) => {
    const id = req.ativoId;
    const atual = await prisma.imovel.findUnique({ where: { id } });
    if (!atual) return res.status(404).json({ error: 'Imóvel não encontrado' });
    const areas = pickAreas(req.body);
    const data = comMapa({ ...pickImovel(req.body), ...(areas ? legadoDasAreas(areas) : {}) }, atual);
    await validarCadastro(data, atual);
    if (areas) data.areas = { deleteMany: {}, create: areas };
    const atualizado = await prisma.imovel.update({ where: { id, codigo: req.params.codigo }, data, include: AREAS }).catch(e => {
      if (e.code === 'P2002') fail('Código já cadastrado.', 409);
      throw e;
    });
    aquecerLocalizacao(atualizado);
    res.json(atualizado);
  }));

  r.delete('/:codigo', requireRole('admin'), asyncHandler(async (req, res) => {
    const id = req.ativoId;
    const oportunidades = await prisma.oportunidade.count({ where: { imovelId: id } });
    const negocios = await prisma.negocio.count({ where: { imovelId: id } });
    if (oportunidades > 0 || negocios > 0) {
      const { status } = await prisma.imovel.findUnique({ where: { id }, select: { status: true } }) || {};
      const vinculos = [
        oportunidades && `${oportunidades} ${oportunidades > 1 ? 'ações da operação' : 'ação da operação'}`,
        negocios && `${negocios} ${negocios > 1 ? 'negócios' : 'negócio'}`,
      ].filter(Boolean).join(' e ');
      return res.status(409).json({
        error: `Este imóvel não pode ser excluído porque tem ${vinculos} no histórico. ${status === 'inativo'
          ? 'Ele já está inativo: a apresentação pública não abre mais e o histórico fica preservado.'
          : 'Marque-o como inativo: a apresentação pública deixa de abrir e o histórico fica preservado.'}`,
      });
    }
    const arquivos = await prisma.imovel.findUnique({
      where: { id },
      include: { fotos: { select: { arquivo: true } }, documentos: { select: { arquivo: true } } },
    });
    await prisma.imovel.delete({ where: { id } });
    // O registro sai do banco, então o código fica livre para um novo cadastro (digitado no campo "Código").
    // Se era o último da numeração automática, a sequência recua para o maior código restante e ele volta a ser sugerido.
    const numero = /^PB-(\d+)$/.exec(arquivos?.codigo || '');
    if (numero) {
      const restantes = await prisma.imovel.findMany({ select: { codigo: true } });
      const maior = restantes.reduce((m, c) => {
        const mm = /^PB-(\d+)$/.exec(c.codigo || '');
        return mm && +mm[1] < 2147483647 ? Math.max(m, +mm[1]) : m;
      }, 0);
      await prisma.sequencia.updateMany({ where: { nome: 'imovel', valor: +numero[1] }, data: { valor: maior } });
    }
    // Arquivos removidos só depois de confirmada a exclusão no banco
    for (const f of [...(arquivos?.fotos || []), ...(arquivos?.documentos || [])]) {
      if (f.arquivo) { try { fs.unlinkSync(path.join(uploadDir, f.arquivo)); } catch {} }
    }
    res.json({ ok: true });
  }));

  // Fotos
  r.post('/:codigo/fotos', upload.array('fotos', 10), asyncHandler(async (req, res) => {
    const id = req.ativoId;
    if (!(await prisma.imovel.findUnique({ where: { id }, select: { id: true } }))) {
      for (const f of req.files || []) { try { fs.unlinkSync(f.path); } catch {} }
      return res.status(404).json({ error: 'Imóvel não encontrado' });
    }
    const count = await prisma.imovelFoto.count({ where: { imovelId: id } });
    const criadas = await Promise.all((req.files || []).map((f, idx) =>
      prisma.imovelFoto.create({
        data: { imovelId: id, arquivo: f.filename, ordem: count + idx, principal: count === 0 && idx === 0, legenda: req.body.legenda || null },
      })));
    res.json(criadas);
  }));

  r.delete('/:codigo/fotos/:fotoId', asyncHandler(async (req, res) => {
    const imovelId = req.ativoId;
    const f = await prisma.imovelFoto.findFirst({ where: { id: +req.params.fotoId, imovelId } });
    if (f) {
      await prisma.imovelFoto.delete({ where: { id: f.id } });
      try { fs.unlinkSync(path.join(uploadDir, f.arquivo)); } catch {}
      // Se a foto excluída era a principal, promove a próxima
      if (f.principal) {
        const proxima = await prisma.imovelFoto.findFirst({ where: { imovelId }, orderBy: { ordem: 'asc' } });
        if (proxima) await prisma.imovelFoto.update({ where: { id: proxima.id }, data: { principal: true } });
      }
    }
    res.json({ ok: true });
  }));

  r.post('/:codigo/fotos/:fotoId/principal', asyncHandler(async (req, res) => {
    const imovelId = req.ativoId;
    const fotoId = +req.params.fotoId;
    const f = await prisma.imovelFoto.findFirst({ where: { id: fotoId, imovelId } });
    if (!f) return res.status(404).json({ error: 'Foto não encontrada' });
    await prisma.imovelFoto.updateMany({ where: { imovelId }, data: { principal: false } });
    res.json(await prisma.imovelFoto.update({ where: { id: fotoId }, data: { principal: true } }));
  }));

  // Documentos (links ou arquivos)
  r.post('/:codigo/documentos', upload.single('arquivo'), asyncHandler(async (req, res) => {
    const { tipo = 'outro', nome } = req.body;
    try {
      await imovelOu404(req.ativoId);
      if (!DOC_TIPOS.includes(tipo)) fail('Tipo de documento inválido');
      const url = urlHttp(req.body.url);
      if (!url && !req.file) fail('Envie um arquivo ou informe um link');
      const documento = await prisma.$transaction(async (tx) => {
        const ultimo = await tx.imovelDocumento.aggregate({ where: { imovelId: req.ativoId }, _max: { ordem: true } });
        return tx.imovelDocumento.create({
          data: { imovelId: req.ativoId, tipo, publicar: tipoAtivo === 'terrenos' && tipo === 'pre_analise' && req.body.publicar === 'true', nome: String(nome || '').trim() || req.file?.originalname || url, url, arquivo: req.file?.filename || null, ordem: (ultimo._max.ordem ?? -1) + 1 },
        });
      });
      res.json(documento);
    } catch (e) {
      if (req.file) { try { fs.unlinkSync(req.file.path); } catch {} }
      throw e;
    }
  }));

  // A lista completa impede que uma aba antiga apague a ordem de documentos novos.
  r.put('/:codigo/documentos/ordem', asyncHandler(async (req, res) => {
    const imovelId = req.ativoId;
    const ids = req.body.ids;
    if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) fail('Ordem de documentos inválida');
    await prisma.$transaction(async tx => {
      const imovel = await tx.imovel.findUnique({ where: { id: imovelId }, select: { id: true } });
      if (!imovel) fail('Imóvel não encontrado', 404);
      const docs = await tx.imovelDocumento.findMany({ where: { imovelId }, select: { id: true } });
      const existentes = new Set(docs.map(d => d.id));
      if (ids.length !== docs.length || ids.some(id => !existentes.has(id))) fail('A lista de documentos mudou. Atualize a página e tente novamente.', 409);
      for (const [ordem, id] of ids.entries()) await tx.imovelDocumento.update({ where: { id }, data: { ordem } });
    });
    res.json({ ok: true });
  }));

  r.patch('/:codigo/documentos/:docId', asyncHandler(async (req, res) => {
    if (tipoAtivo === 'terrenos' && typeof req.body.publicar === 'boolean') {
      const doc = await prisma.imovelDocumento.findFirst({ where: { id: +req.params.docId, imovelId: req.ativoId, tipo: 'pre_analise' } });
      if (!doc) return res.status(404).json({ error: 'Pré-Análise não encontrada' });
      return res.json(await prisma.imovelDocumento.update({ where: { id: doc.id }, data: { publicar: req.body.publicar } }));
    }
    const nome = typeof req.body.nome === 'string' ? req.body.nome.trim() : '';
    if (!nome || nome.length > 255) fail('Informe um nome de até 255 caracteres');
    const doc = await prisma.imovelDocumento.findFirst({ where: { id: +req.params.docId, imovelId: req.ativoId } });
    if (!doc) return res.status(404).json({ error: 'Documento não encontrado' });
    res.json(await prisma.imovelDocumento.update({ where: { id: doc.id }, data: { nome } }));
  }));

  r.delete('/:codigo/documentos/:docId', asyncHandler(async (req, res) => {
    const imovelId = req.ativoId;
    const d = await prisma.imovelDocumento.findFirst({ where: { id: +req.params.docId, imovelId } });
    if (d) {
      await prisma.imovelDocumento.delete({ where: { id: d.id } });
      if (d.arquivo) { try { fs.unlinkSync(path.join(uploadDir, d.arquivo)); } catch {} }
    }
    res.json({ ok: true });
  }));

  // Despesas — financeiro: restrito a admin em todas as operações
  r.get('/:codigo/despesas', requireRole('admin'), asyncHandler(async (req, res) => {
    res.json(await prisma.imovelDespesa.findMany({
      where: { imovelId: req.ativoId },
      orderBy: { criadoEm: 'desc' },
    }));
  }));

  r.post('/:codigo/despesas', requireRole('admin'), asyncHandler(async (req, res) => {
    const imovelId = req.ativoId;
    const imovel = await prisma.imovel.findUnique({ where: { id: imovelId } });
    if (!imovel) return res.status(404).json({ error: 'Imóvel não encontrado' });
    const { descricao, valor, data } = req.body || {};
    if (!descricao || !String(descricao).trim()) return res.status(400).json({ error: 'Descrição obrigatória' });
    const v = num(valor);
    if (v == null || Number.isNaN(v) || !Number.isFinite(v)) return res.status(400).json({ error: 'Valor obrigatório' });
    if (v <= 0) return res.status(400).json({ error: 'Valor deve ser maior que zero. Para correções, use estorno.' });
    // Moeda: no máximo 2 casas decimais (centavos)
    if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-9) return res.status(400).json({ error: 'Valor deve ter no máximo 2 casas decimais' });
    // Data civil estrita: formato YYYY-MM-DD e dia/mês/ano reais
    let dataCivil = null;
    if (data) {
      const m = String(data).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return res.status(400).json({ error: 'Data deve estar no formato AAAA-MM-DD' });
      const [y, mo, dd] = [+m[1], +m[2], +m[3]];
      const dt = new Date(Date.UTC(y, mo - 1, dd, 12));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== dd) {
        return res.status(400).json({ error: 'Data inválida' });
      }
      dataCivil = dt;
    }
    res.json(await prisma.imovelDespesa.create({
      data: {
        imovelId,
        descricao: String(descricao).trim(),
        valor: v,
        data: dataCivil,
        criadoPorId: req.user.id,
      },
    }));
  }));

  // Estorno preserva histórico: marca o lançamento, não apaga
  r.post('/:codigo/despesas/:despesaId/estornar', requireRole('admin'), asyncHandler(async (req, res) => {
    const imovelId = req.ativoId;
    const { motivo } = req.body || {};
    const d = await prisma.imovelDespesa.findFirst({ where: { id: +req.params.despesaId, imovelId } });
    if (!d) return res.status(404).json({ error: 'Despesa não encontrada' });
    if (d.estornada) return res.status(409).json({ error: 'Despesa já estornada' });
    res.json(await prisma.imovelDespesa.update({
      where: { id: d.id },
      data: { estornada: true, estornadoEm: new Date(), estornoMotivo: String(motivo || '').trim() || null },
    }));
  }));

  // Despesa não é apagada — o histórico financeiro é preservado via estorno
  r.delete('/:codigo/despesas/:despesaId', requireRole('admin'), asyncHandler(async (req, res) => {
    const d = await prisma.imovelDespesa.findFirst({ where: { id: +req.params.despesaId, imovelId: req.ativoId } });
    if (!d) return res.status(404).json({ error: 'Despesa não encontrada' });
    return res.status(409).json({ error: 'Lançamentos financeiros não são excluídos. Use o estorno para reverter.' });
  }));

  // Apresentações por segmento: uma por segmento em cada imóvel. Nada aqui altera o imóvel nem a apresentação principal.
  r.post('/:codigo/apresentacoes-segmento', asyncHandler(async (req, res) => {
    const seg = segmentoOu400(req.body?.segmento);
    const imovel = await prisma.imovel.findUnique({ where: { id: req.ativoId } });
    if (!imovel) return res.status(404).json({ error: 'Imóvel não encontrado' });
    const existe = await prisma.apresentacaoSegmento.findUnique({ where: { imovelId_segmento: { imovelId: imovel.id, segmento: seg.chave } } });
    if (existe) return res.status(409).json({ error: `Este imóvel já tem a apresentação de ${seg.nome} (${codigoSegmento(imovel, seg)}). Use "Regenerar" para atualizá-la.` });
    const concorrentes = await fotografarConcorrentes(imovel, seg);
    try {
      res.json(resumoSegmento(imovel, await prisma.apresentacaoSegmento.create({ data: { imovelId: imovel.id, segmento: seg.chave, concorrentes } })));
    } catch (e) {
      if (e.code === 'P2002') return res.status(409).json({ error: `Este imóvel já tem a apresentação de ${seg.nome}.` });
      throw e;
    }
  }));

  // Regenerar: consulta de novo os concorrentes e substitui a versão anterior; o código não muda
  r.post('/:codigo/apresentacoes-segmento/:segmento/regenerar', asyncHandler(async (req, res) => {
    const seg = segmentoOu400(req.params.segmento);
    const imovel = await prisma.imovel.findUnique({ where: { id: req.ativoId } });
    const where = { imovelId_segmento: { imovelId: req.ativoId, segmento: seg.chave } };
    if (!imovel || !(await prisma.apresentacaoSegmento.findUnique({ where }))) return res.status(404).json({ error: 'Apresentação não encontrada' });
    const concorrentes = await fotografarConcorrentes(imovel, seg, { validade: 24 * 60 * 60 * 1000 });
    res.json(resumoSegmento(imovel, await prisma.apresentacaoSegmento.update({ where, data: { concorrentes, geradoEm: new Date() } })));
  }));

  r.delete('/:codigo/apresentacoes-segmento/:segmento', asyncHandler(async (req, res) => {
    const seg = segmentoOu400(req.params.segmento);
    const { count } = await prisma.apresentacaoSegmento.deleteMany({ where: { imovelId: req.ativoId, segmento: seg.chave } });
    if (!count) return res.status(404).json({ error: 'Apresentação não encontrada' });
    res.json({ ok: true });
  }));

  // Flash de Mercado (análise de inteligência)
  r.post('/:codigo/analise', asyncHandler(async (req, res) => {
    const i = await prisma.imovel.findUnique({ where: { id: req.ativoId } });
    if (!i) return res.status(404).json({ error: 'Não encontrado' });
    aquecerLocalizacao(i); // o relatório usa o entorno da rua: a consulta (lenta) começa já
    const a = await gerarAnalise(i);
    res.json(await prisma.analiseMercado.create({
      data: { imovelId: i.id, score: a.score, resumo: a.resumo, conteudoJson: JSON.stringify(a.conteudo), modelo: a.modelo },
    }));
  }));

  return r;
};
