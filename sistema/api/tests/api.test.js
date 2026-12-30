const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, stop, req, login, getBase } = require('./helpers');

let token;

before(async () => {
  await start();
  const res = await login();
  assert.equal(res.status, 200);
  token = res.body.token;
});

after(stop);

test('healthz responde ok', async () => {
  const res = await req('GET', '/api/healthz');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});

test('login rejeita senha errada e aceita a certa', async () => {
  const bad = await login('admin@teste.dev', 'errada');
  assert.equal(bad.status, 401);
  const good = await login();
  assert.equal(good.status, 200);
  assert.ok(good.body.token);
  assert.equal(good.body.usuario.email, 'admin@teste.dev');
});

test('rotas protegidas exigem token', async () => {
  for (const p of ['/api/dashboard', '/api/imoveis', '/api/empresas', '/api/leads',
    '/api/proprietarios', '/api/parceiros', '/api/financeiro', '/api/oportunidades', '/api/usuarios']) {
    const res = await req('GET', p);
    assert.equal(res.status, 401, `${p} deveria exigir auth`);
  }
});

test('auth/me retorna usuário logado', async () => {
  const res = await req('GET', '/api/auth/me', { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.email, 'admin@teste.dev');
});

test('CRUD de empresas', async () => {
  const created = await req('POST', '/api/empresas', { token, body: { nome: 'Empresa Teste', segmento: 'Varejo' } });
  assert.equal(created.status, 200);
  const id = created.body.id;

  const semNome = await req('POST', '/api/empresas', { token, body: {} });
  assert.equal(semNome.status, 400);

  const got = await req('GET', `/api/empresas/${id}`, { token });
  assert.equal(got.body.nome, 'Empresa Teste');

  const updated = await req('PUT', `/api/empresas/${id}`, { token, body: { nome: 'Empresa Editada' } });
  assert.equal(updated.body.nome, 'Empresa Editada');

  const del = await req('DELETE', `/api/empresas/${id}`, { token });
  assert.equal(del.status, 200);
  assert.equal((await req('GET', `/api/empresas/${id}`, { token })).status, 404);
});

test('CRUD de leads', async () => {
  const created = await req('POST', '/api/leads', { token, body: { nome: 'Lead Teste', telefone: '21999990000' } });
  assert.equal(created.status, 200);
  assert.equal(created.body.status, 'novo');
  const id = created.body.id;

  const list = await req('GET', '/api/leads', { token });
  assert.ok(list.body.some((l) => l.id === id));

  assert.equal((await req('DELETE', `/api/leads/${id}`, { token })).status, 200);
});

test('CRUD de proprietários', async () => {
  const created = await req('POST', '/api/proprietarios', { token, body: { nome: 'Prop Teste', telefone: '21988880000' } });
  assert.equal(created.status, 200);
  assert.equal(created.body.tipoPessoa, 'pf');
  assert.equal((await req('DELETE', `/api/proprietarios/${created.body.id}`, { token })).status, 200);
});

test('CRUD de parceiros', async () => {
  const created = await req('POST', '/api/parceiros', { token, body: { nome: 'Parceiro Teste', tipo: 'indicador' } });
  assert.equal(created.status, 200);
  assert.equal((await req('DELETE', `/api/parceiros/${created.body.id}`, { token })).status, 200);
});

test('imóvel: cria, gera código, despesa e exclui', async () => {
  const created = await req('POST', '/api/imoveis', {
    token,
    body: { titulo: 'Loja Teste', tipo: 'locacao', endereco: 'Rua Teste', cidade: 'Rio de Janeiro', uf: 'RJ', aluguel: 10000 },
  });
  assert.equal(created.status, 200);
  assert.match(created.body.codigo, /^PB-\d+$/);
  const codigo = created.body.codigo;

  const desp = await req('POST', `/api/imoveis/${codigo}/despesas`, {
    token,
    body: { descricao: 'IPTU', valor: 500, data: '2026-09-01' },
  });
  assert.equal(desp.status, 200, JSON.stringify(desp.body));
  // Data civil não desloca de fuso
  assert.ok(String(desp.body.data).startsWith('2026-09-01'));

  const desps = await req('GET', `/api/imoveis/${codigo}/despesas`, { token });
  assert.ok(Array.isArray(desps.body));

  // A despesa não pode ser excluída isoladamente; ao excluir o imóvel, é removida junto.
  assert.equal((await req('DELETE', `/api/imoveis/${codigo}/despesas/${desp.body.id}`, { token })).status, 409);
  assert.equal((await req('DELETE', `/api/imoveis/${codigo}`, { token })).status, 200);
  assert.equal((await req('GET', `/api/imoveis/${codigo}`, { token })).status, 404);
});

test('imóveis: código real e ordenação numérica também na paginação', async () => {
  const codigos = ['PB-90010', 'PB-90002', 'PB-90001'];
  const imoveis = [];
  for (const codigo of codigos) {
    const r = await req('POST', '/api/imoveis', { token, body: { codigo, endereco: 'Rua Ordenação', cidade: 'RJ' } });
    assert.equal(r.status, 200);
    imoveis.push(r.body);
  }
  const lista = await req('GET', '/api/imoveis?q=Rua%20Ordena%C3%A7%C3%A3o', { token });
  assert.deepEqual(lista.body.map(i => i.codigo), ['PB-90001', 'PB-90002', 'PB-90010']);
  const pagina = await req('GET', '/api/imoveis?q=Rua%20Ordena%C3%A7%C3%A3o&pagina=2&porPagina=1', { token });
  assert.equal(pagina.body.items[0].codigo, 'PB-90002');
  for (const im of imoveis) await req('DELETE', `/api/imoveis/${im.codigo}`, { token });
});

test('despesa negativa ou inválida é rejeitada', async () => {
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua X', cidade: 'RJ' } });
  const codigo = im.body.codigo;
  assert.equal((await req('POST', `/api/imoveis/${codigo}/despesas`, { token, body: { descricao: 'X', valor: -100 } })).status, 400);
  assert.equal((await req('POST', `/api/imoveis/${codigo}/despesas`, { token, body: { descricao: 'X' } })).status, 400);
  assert.equal((await req('POST', `/api/imoveis/${codigo}/despesas`, { token, body: { descricao: '  ', valor: 10 } })).status, 400);
  // Precisão monetária: 1.005 tem 3 casas → rejeita
  assert.equal((await req('POST', `/api/imoveis/${codigo}/despesas`, { token, body: { descricao: 'X', valor: 1.005 } })).status, 400);
  // Data civil estrita: 30 de fevereiro não normaliza para março
  assert.equal((await req('POST', `/api/imoveis/${codigo}/despesas`, { token, body: { descricao: 'X', valor: 10, data: '2026-02-30' } })).status, 400);
  assert.equal((await req('POST', `/api/imoveis/${codigo}/despesas`, { token, body: { descricao: 'X', valor: 10, data: '30/02/2026' } })).status, 400);
});

test('código de imóvel não colide após exclusão', async () => {
  const a = await req('POST', '/api/imoveis', { token, body: { endereco: 'A', cidade: 'RJ' } });
  const b = await req('POST', '/api/imoveis', { token, body: { endereco: 'B', cidade: 'RJ' } });
  await req('DELETE', `/api/imoveis/${a.body.codigo}`, { token });
  const c = await req('POST', '/api/imoveis', { token, body: { endereco: 'C', cidade: 'RJ' } });
  assert.equal(c.status, 200);
  assert.notEqual(c.body.codigo, b.body.codigo);
});

test('código: fronteira 999/1000, manual duplicado e não numérico', async () => {
  // Códigos manuais na fronteira textual (o bug era ordenação lexicográfica)
  const p999 = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua 999', cidade: 'RJ', codigo: 'PB-999' } });
  assert.equal(p999.status, 200);
  const p1000 = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua 1000', cidade: 'RJ', codigo: 'PB-1000' } });
  assert.equal(p1000.status, 200);
  const pOutro = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua ZZ', cidade: 'RJ', codigo: 'GALPAO-01' } });
  assert.equal(pOutro.status, 200);

  // Automático deve gerar PB-1001+ (não colide nem regredir)
  const auto = await req('POST', '/api/imoveis', { token, body: { endereco: 'Auto', cidade: 'RJ' } });
  assert.equal(auto.status, 200, JSON.stringify(auto.body));
  const n = +String(auto.body.codigo).replace('PB-', '');
  assert.ok(n >= 1001, `esperava >= PB-1001, veio ${auto.body.codigo}`);

  // Manual duplicado → 409, sem substituição silenciosa
  assert.equal((await req('POST', '/api/imoveis', { token, body: { endereco: 'Dup', cidade: 'RJ', codigo: 'PB-999' } })).status, 409);
  assert.equal((await req('POST', '/api/imoveis', { token, body: { endereco: 'Dup', cidade: 'RJ', codigo: 'GALPAO-01' } })).status, 409);
});

test('imóvel sem endereço/cidade retorna 400', async () => {
  const res = await req('POST', '/api/imoveis', { token, body: { titulo: 'Sem endereço' } });
  assert.equal(res.status, 400);
});

test('oportunidade sem vínculos retorna 400', async () => {
  const res = await req('POST', '/api/oportunidades', { token, body: {} });
  assert.equal(res.status, 400);
});

test('oportunidade vincula imóvel e empresa', async () => {
  const im = await req('POST', '/api/imoveis', { token, body: { titulo: 'Loja Vinculo', endereco: 'Rua V', cidade: 'Rio de Janeiro' } });
  const em = await req('POST', '/api/empresas', { token, body: { nome: 'Empresa Vinculo' } });
  const op = await req('POST', '/api/oportunidades', {
    token,
    body: { imovelId: im.body.id, empresaId: em.body.id },
  });
  assert.equal(op.status, 200, JSON.stringify(op.body));
  assert.equal(op.body.etapa, 'apresentado');

  const upd = await req('PUT', `/api/oportunidades/${op.body.id}`, { token, body: { etapa: 'negociacao' } });
  assert.equal(upd.body.etapa, 'negociacao');

  assert.equal((await req('DELETE', `/api/oportunidades/${op.body.id}`, { token })).status, 200);
});

test('usuários: cria comercial e impede autoexclusão', async () => {
  const created = await req('POST', '/api/usuarios', {
    token,
    body: { nome: 'Comercial Teste', email: 'comercial@teste.dev', senha: 'senha12345' },
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));

  const fraca = await req('POST', '/api/usuarios', {
    token,
    body: { nome: 'X', email: 'x@teste.dev', senha: '123' },
  });
  assert.equal(fraca.status, 400);

  const me = await req('GET', '/api/auth/me', { token });
  const selfDel = await req('DELETE', `/api/usuarios/${me.body.id}`, { token });
  assert.equal(selfDel.status, 400);

  assert.equal((await req('DELETE', `/api/usuarios/${created.body.id}`, { token })).status, 200);
});

test('entorno: uma contagem por tipo de estação, sem repetir a mesma estação nem contar o bonde', () => {
  const { resumir } = require('../src/services/entorno');
  const geo = { lat: -22.9, lon: -43.2 };
  const el = (tags) => ({ type: 'node', lat: -22.9, lon: -43.2, tags });
  const r = resumir([
    el({ railway: 'station', station: 'subway', name: 'Tijuca' }), { type: 'way', center: { lat: -22.9, lon: -43.2 }, tags: { railway: 'station', station: 'subway', name: 'Tijuca' } },
    el({ railway: 'station', train: 'yes', name: 'Méier' }),
    el({ highway: 'bus_stop', name: 'Taquara', network: 'BRT Rio' }), el({ highway: 'bus_stop', name: 'Taquara', operator: 'BRT Rio' }),
    el({ railway: 'tram_stop', name: 'Cinelândia', network: 'VLT Carioca' }), el({ railway: 'tram_stop', name: 'Carioca', network: 'Bonde de Santa Teresa' }),
    el({ highway: 'bus_stop', name: 'Ponto' }),
  ], geo, { endereco: 'Rua A' });
  assert.deepEqual(r.transporte.map(l => [l.rotulo, l.r1000]), [['Pontos de ônibus', 1], ['Estações de metrô', 1], ['Estações de trem', 1], ['Estações de BRT', 1], ['Estações de VLT', 1], ['Terminais de barcas', 0]]);
});

test('dashboard e financeiro respondem', async () => {
  const painel = await req('GET', '/api/dashboard', { token });
  assert.equal(painel.status, 200);
  assert.ok(Array.isArray(painel.body.pendencias.semFoto) && Array.isArray(painel.body.pendencias.semAnalise) && Array.isArray(painel.body.acoesAbertas));
  assert.equal((await req('GET', '/api/financeiro', { token })).status, 200);
});

test('rota de API inexistente retorna 404 json', async () => {
  const res = await req('GET', '/api/nao-existe', { token });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'Rota não encontrada');
});

test('lead rejeita nome em branco, e-mail inválido e status inventado', async () => {
  assert.equal((await req('POST', '/api/leads', { token, body: { nome: '   ' } })).status, 400);
  assert.equal((await req('POST', '/api/leads', { token, body: { nome: 'A', email: 'naoemail' } })).status, 400);
  assert.equal((await req('POST', '/api/leads', { token, body: { nome: 'A', status: 'inventado' } })).status, 400);
});

test('troca de senha exige 8+ caracteres', async () => {
  const res = await req('POST', '/api/auth/trocar-senha', { token, body: { atual: 'prospeccao123', nova: 'x' } });
  assert.equal(res.status, 400);
});

test('usuário desativado perde acesso imediatamente', async () => {
  const u = await req('POST', '/api/usuarios', {
    token,
    body: { nome: 'Temp', email: 'temp@teste.dev', senha: 'senha12345' },
  });
  const t = await login('temp@teste.dev', 'senha12345');
  assert.equal(t.status, 200);
  const tempToken = t.body.token;
  assert.equal((await req('GET', '/api/leads', { token: tempToken })).status, 200);

  await req('PUT', `/api/usuarios/${u.body.id}`, { token, body: { ativo: false } });
  assert.equal((await req('GET', '/api/leads', { token: tempToken })).status, 401);
});

test('financeiro é restrito a admin', async () => {
  const u = await req('POST', '/api/usuarios', {
    token,
    body: { nome: 'Comer', email: 'comer@teste.dev', senha: 'senha12345' },
  });
  const t = await login('comer@teste.dev', 'senha12345');
  assert.equal((await req('GET', '/api/financeiro', { token: t.body.token })).status, 403);
  assert.equal((await req('GET', '/api/usuarios', { token: t.body.token })).status, 403);
  assert.equal((await req('GET', '/api/leads', { token: t.body.token })).status, 200);
});

test('empresa com oportunidade não pode ser excluída', async () => {
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Z', cidade: 'RJ' } });
  const em = await req('POST', '/api/empresas', { token, body: { nome: 'Empresa Travada' } });
  await req('POST', '/api/oportunidades', { token, body: { imovelId: im.body.id, empresaId: em.body.id } });
  assert.equal((await req('DELETE', `/api/empresas/${em.body.id}`, { token })).status, 409);
});

test('apresentação pública não expõe documentos internos nem imóvel inativo', async () => {
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Doc', cidade: 'RJ' } });
  const codigo = im.body.codigo;
  // doc interno via URL
  await req('POST', `/api/imoveis/${codigo}/documentos`, {
    token,
    body: { tipo: 'doc_locatario', nome: 'Interno', url: 'https://interno.exemplo/doc' },
  });
  const html = await req('GET', `/apresentacao/imoveis/${codigo}`);
  assert.equal(html.status, 200);
  assert.ok(!String(html.body).includes('interno.exemplo'), 'doc interno não deve aparecer');

  // inativo → 404
  await req('PUT', `/api/imoveis/${codigo}`, { token, body: { status: 'inativo' } });
  assert.equal((await req('GET', `/apresentacao/imoveis/${codigo}`)).status, 404);
  assert.equal((await req('GET', `/api/public/imoveis/${codigo}`)).status, 404);
});

test('captação pública de lead funciona, deduplica e valida', async () => {
  const ok = await req('POST', '/api/public/leads', {
    body: { nome: 'Visitante Site', telefone: '21977770000', mensagem: 'Quero um ponto' },
  });
  assert.equal(ok.status, 201);
  const dup = await req('POST', '/api/public/leads', {
    body: { nome: 'Visitante Site', telefone: '21977770000', mensagem: 'Quero um ponto' },
  });
  // Retry idêntico da mesma submissão → duplicado
  assert.equal(dup.body.duplicado, true);
  assert.equal((await req('POST', '/api/public/leads', { body: { nome: 'X' } })).status, 400);
  assert.equal((await req('POST', '/api/public/leads', { body: { nome: 'A', email: 'ruim' } })).status, 400);
});

test('reenvio com mensagem diferente vira nova interação, não novo lead', async () => {
  const primeiro = await req('POST', '/api/public/leads', {
    body: { nome: 'Maria Silva', email: 'maria@teste.dev', mensagem: 'Procuro loja no Centro' },
  });
  assert.equal(primeiro.status, 201);
  const segundo = await req('POST', '/api/public/leads', {
    body: { nome: 'Maria Silva', email: 'MARIA@teste.dev', mensagem: 'Agora quero galpão em Duque de Caxias' },
  });
  assert.equal(segundo.status, 201);
  assert.equal(segundo.body.novaInteracao, true);
  assert.equal(segundo.body.leadId, primeiro.body.leadId, 'mesmo contato → mesmo lead');

  const lead = await req('GET', `/api/leads/${primeiro.body.leadId}`, { token });
  const msgs = (lead.body.interacoes || []).map((i) => i.mensagem);
  assert.ok(msgs.includes('Procuro loja no Centro'));
  assert.ok(msgs.includes('Agora quero galpão em Duque de Caxias'), 'nova mensagem preservada no histórico');

  // Telefone compartilhado por pessoa diferente → lead novo, sem mesclar
  const outro = await req('POST', '/api/public/leads', {
    body: { nome: 'João Outro', telefone: '21977770000', mensagem: 'Sou outra pessoa' },
  });
  assert.equal(outro.status, 201);
  assert.notEqual(outro.body.leadId, primeiro.body.leadId, 'pessoas diferentes não são mescladas por telefone');
});

test('conversão de lead cria empresa e é idempotente', async () => {
  const lead = await req('POST', '/api/leads', { token, body: { nome: 'Lead Conversão', interesse: 'Loja RJ' } });
  const conv = await req('POST', `/api/leads/${lead.body.id}/converter`, {
    token,
    body: { empresaNome: 'Empresa Convertida' },
  });
  assert.equal(conv.status, 200, JSON.stringify(conv.body));
  assert.equal(conv.body.lead.status, 'convertido');
  assert.equal(conv.body.empresa.nome, 'Empresa Convertida');
  // Telefone/e-mail do lead preservados na empresa
  const lead2 = await req('POST', '/api/leads', { token, body: { nome: 'Lead Contato', telefone: '21966660000', email: 'lead@x.dev' } });
  const conv2 = await req('POST', `/api/leads/${lead2.body.id}/converter`, { token, body: { empresaNome: 'Empresa Contato' } });
  assert.equal(conv2.body.empresa.telefone, '21966660000');
  assert.equal(conv2.body.empresa.email, 'lead@x.dev');

  // Segunda conversão → idempotente: retorna o mesmo vínculo, sem duplicar empresa
  const reconv = await req('POST', `/api/leads/${lead.body.id}/converter`, { token, body: { empresaNome: 'Outra Empresa' } });
  assert.equal(reconv.status, 200);
  assert.equal(reconv.body.jaConvertido, true);
  assert.equal(reconv.body.empresa.id, conv.body.empresa.id);

  // Reverter status p/ novo e converter de novo → ainda retorna vínculo original
  await req('PUT', `/api/leads/${lead.body.id}`, { token, body: { status: 'novo' } });
  const reconv2 = await req('POST', `/api/leads/${lead.body.id}/converter`, { token, body: {} });
  assert.equal(reconv2.body.empresa.id, conv.body.empresa.id);

  // Status "convertido" manual sem vínculo → rejeitado
  const lead3 = await req('POST', '/api/leads', { token, body: { nome: 'Lead Fake' } });
  assert.equal((await req('PUT', `/api/leads/${lead3.body.id}`, { token, body: { status: 'convertido' } })).status, 400);

  // IDs inexistentes → 4xx, não 500
  assert.equal((await req('POST', `/api/leads/${lead3.body.id}/converter`, { token, body: { empresaId: 99999 } })).status, 404);
  assert.equal((await req('POST', `/api/leads/${lead3.body.id}/converter`, { token, body: { empresaId: 'abc' } })).status, 400);
  assert.equal((await req('POST', '/api/leads/99999/converter', { token, body: {} })).status, 404);
});

test('B02: comercial não acessa despesas por nenhum caminho', async () => {
  const u = await req('POST', '/api/usuarios', {
    token,
    body: { nome: 'Com B02', email: 'b02@teste.dev', senha: 'senha12345' },
  });
  const t = await login('b02@teste.dev', 'senha12345');
  const ct = t.body.token;

  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua B02', cidade: 'RJ' } });
  const desp = await req('POST', `/api/imoveis/${im.body.codigo}/despesas`, { token, body: { descricao: 'IPTU', valor: 100 } });

  assert.equal((await req('GET', `/api/imoveis/${im.body.codigo}/despesas`, { token: ct })).status, 403);
  assert.equal((await req('POST', `/api/imoveis/${im.body.codigo}/despesas`, { token: ct, body: { descricao: 'X', valor: 1 } })).status, 403);
  assert.equal((await req('DELETE', `/api/imoveis/${im.body.codigo}/despesas/${desp.body.id}`, { token: ct })).status, 403);
  assert.equal((await req('POST', `/api/imoveis/${im.body.codigo}/despesas/${desp.body.id}/estornar`, { token: ct, body: {} })).status, 403);
  assert.equal((await req('GET', '/api/financeiro', { token: ct })).status, 403);

  // Detalhe do imóvel para comercial não inclui despesas
  const det = await req('GET', `/api/imoveis/${im.body.codigo}`, { token: ct });
  assert.equal(det.status, 200);
  assert.ok(!('despesas' in det.body), 'payload de comercial não deve conter despesas');
});

test('B01: documento privado exige auth; público e foto são abertos', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const uploadDir = path.join(__dirname, '..', 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const arquivoPriv = `teste-priv-${process.pid}.txt`;
  const arquivoPub = `teste-pub-${process.pid}.txt`;
  fs.writeFileSync(path.join(uploadDir, arquivoPriv), 'conteudo privado');
  fs.writeFileSync(path.join(uploadDir, arquivoPub), 'conteudo publico');

  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Upload', cidade: 'RJ' } });
  const { prisma } = require('./helpers');
  await prisma.imovelDocumento.create({ data: { imovelId: im.body.id, tipo: 'doc_locatario', nome: 'Privado', arquivo: arquivoPriv } });
  await prisma.imovelDocumento.create({ data: { imovelId: im.body.id, tipo: 'planta', nome: 'Planta', arquivo: arquivoPub } });

  // Anônimo: privado negado, público liberado, inexistente 404
  assert.equal((await req('GET', `/uploads/${arquivoPriv}`)).status, 401);
  assert.equal((await req('GET', `/uploads/${arquivoPub}`)).status, 200);
  assert.equal((await req('GET', `/uploads/nao-existe-${process.pid}.txt`)).status, 404);
  // Path traversal bloqueado
  assert.equal((await req('GET', '/uploads/..%2Fprisma%2Fschema.prisma')).status !== 200, true);

  // Autorizado (header e query token) baixa o privado
  assert.equal((await req('GET', `/uploads/${arquivoPriv}`, { token })).status, 200);
  // sessão na URL não vale mais; só o token curto de arquivo
  assert.equal((await fetch(`${getBase()}/uploads/${arquivoPriv}?token=${token}`)).status, 401);
  const arquivoToken = (await req('GET', '/api/auth/token-arquivo', { token })).body.token;
  assert.equal((await req('GET', '/api/auth/me', { token: arquivoToken })).status, 401);
  const viaQuery = await fetch(`${getBase()}/uploads/${arquivoPriv}?token=${arquivoToken}`);
  assert.equal(viaQuery.status, 200);
  assert.match(viaQuery.headers.get('cache-control') || '', /no-store/);

  // Revogação: trocar tipo público → privado bloqueia acesso anônimo seguinte
  await prisma.imovelDocumento.updateMany({ where: { arquivo: arquivoPub }, data: { tipo: 'doc_locatario' } });
  assert.equal((await req('GET', `/uploads/${arquivoPub}`)).status, 401);

  fs.unlinkSync(path.join(uploadDir, arquivoPriv));
  fs.unlinkSync(path.join(uploadDir, arquivoPub));
});

test('CRM operacional: responsável, próxima ação e atividades', async () => {
  const lead = await req('POST', '/api/leads', { token, body: { nome: 'Lead CRM' } });
  const id = lead.body.id;
  const me = await req('GET', '/api/auth/me', { token });

  // Responsável e próxima ação com data civil
  const upd = await req('PUT', `/api/leads/${id}`, {
    token,
    body: { responsavelId: me.body.id, proximaAcao: 'Retornar ligação', proximaAcaoEm: '2026-10-01' },
  });
  assert.equal(upd.status, 200, JSON.stringify(upd.body));
  assert.equal(upd.body.responsavelId, me.body.id);
  assert.ok(String(upd.body.proximaAcaoEm).startsWith('2026-10-01'));

  // Responsável inexistente → 400; data inválida → 400
  assert.equal((await req('PUT', `/api/leads/${id}`, { token, body: { responsavelId: 99999 } })).status, 400);
  assert.equal((await req('PUT', `/api/leads/${id}`, { token, body: { proximaAcaoEm: '2026-02-30' } })).status, 400);

  // Lista de responsáveis acessível a não-admin
  const u = await req('POST', '/api/usuarios', { token, body: { nome: 'C', email: 'c2@teste.dev', senha: 'senha12345' } });
  const t = await login('c2@teste.dev', 'senha12345');
  const resp = await req('GET', '/api/leads/responsaveis', { token: t.body.token });
  assert.equal(resp.status, 200);
  assert.ok(resp.body.every((x) => x.id && x.nome && !x.email), 'só id/nome');

  // Atividade manual + atividade automática de mudança de status
  const at = await req('POST', `/api/leads/${id}/atividades`, { token, body: { tipo: 'ligacao', texto: 'Liguei, pediu retorno' } });
  assert.equal(at.status, 201);
  assert.equal(at.body.autorId, me.body.id);
  assert.equal((await req('POST', `/api/leads/${id}/atividades`, { token, body: { texto: '' } })).status, 400);
  await req('PUT', `/api/leads/${id}`, { token, body: { status: 'em_contato' } });

  const det = await req('GET', `/api/leads/${id}`, { token });
  const tipos = det.body.atividades.map((a) => a.tipo);
  assert.ok(tipos.includes('ligacao'));
  assert.ok(tipos.includes('status'), 'mudança de status vira atividade');
  assert.equal(det.body.responsavel.id, me.body.id);
});

test('financeiro: lançamentos com baixa, estorno e resumo', async () => {
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Fin', cidade: 'RJ' } });
  const em = await req('POST', '/api/empresas', { token, body: { nome: 'Emp Fin' } });

  // Receita de comissão + despesa de repasse
  const rec = await req('POST', '/api/financeiro/lancamentos', {
    token,
    body: { tipo: 'receita', categoria: 'comissao', descricao: 'Comissão locação', valor: 2500, vencimento: '2026-10-10', imovelId: im.body.id, empresaId: em.body.id },
  });
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  assert.equal(rec.body.status, 'previsto');

  // Validações
  assert.equal((await req('POST', '/api/financeiro/lancamentos', { token, body: { tipo: 'x', categoria: 'aluguel', descricao: 'a', valor: 1 } })).status, 400);
  assert.equal((await req('POST', '/api/financeiro/lancamentos', { token, body: { tipo: 'receita', categoria: 'aluguel', descricao: 'a', valor: 1.005 } })).status, 400);
  assert.equal((await req('POST', '/api/financeiro/lancamentos', { token, body: { tipo: 'receita', categoria: 'aluguel', descricao: 'a', valor: 10, vencimento: '2026-02-30' } })).status, 400);
  assert.equal((await req('POST', '/api/financeiro/lancamentos', { token, body: { tipo: 'receita', categoria: 'aluguel', descricao: 'a', valor: 10, imovelId: 99999 } })).status, 400);

  // Baixa com valor diferente
  const bx = await req('POST', `/api/financeiro/lancamentos/${rec.body.id}/baixar`, {
    token, body: { pagoEm: '2026-10-09', valorPago: 2400, formaPagamento: 'pix' },
  });
  assert.equal(bx.status, 200);
  assert.equal(bx.body.status, 'pago');
  assert.equal(Number(bx.body.valorPago), 2400);
  // Baixa dupla → 409; estorno de pago preserva histórico
  assert.equal((await req('POST', `/api/financeiro/lancamentos/${rec.body.id}/baixar`, { token, body: {} })).status, 409);

  const desp = await req('POST', '/api/financeiro/lancamentos', {
    token, body: { tipo: 'despesa', categoria: 'repasse', descricao: 'Repasse proprietário', valor: 2000, vencimento: '2020-01-01', imovelId: im.body.id },
  });
  const resumo = await req('GET', '/api/financeiro/resumo', { token });
  assert.equal(resumo.body.receitaRealizada, 2400);
  assert.equal(resumo.body.despesaPrevista, 2000);
  assert.equal(resumo.body.resultadoRealizado, 2400); // receita paga 2400 − despesa paga 0
  assert.equal(resumo.body.resultadoPrevisto, -2000); // receita prevista 0 − despesa prevista 2000
  assert.ok(resumo.body.vencidos.qtd >= 1, 'repasse vencido conta como em aberto');

  // Estorno preserva lançamento e sai dos totais
  await req('POST', `/api/financeiro/lancamentos/${desp.body.id}/estornar`, { token, body: { motivo: 'Erro' } });
  const resumo2 = await req('GET', '/api/financeiro/resumo', { token });
  assert.equal(resumo2.body.despesaPrevista, 0);

  // Paginação server-side
  const pag = await req('GET', '/api/financeiro/lancamentos?pagina=1&porPagina=1', { token });
  assert.equal(pag.body.items.length, 1);
  assert.equal(pag.body.total, 2);
  assert.equal(pag.body.paginas, 2);

  // Comercial continua fora
  const t = await login('b02@teste.dev', 'senha12345');
  assert.equal((await req('GET', '/api/financeiro/lancamentos', { token: t.body.token })).status, 403);
});

test('financeiro v2: edição, duplicação, pagador e resultado por imóvel', async () => {
  const { body: { token } } = await login();
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Fin V2', cidade: 'Rio de Janeiro' } });

  const l = await req('POST', '/api/financeiro/lancamentos', {
    token, body: { tipo: 'receita', categoria: 'comissao', descricao: 'Comissão PB', valor: 50000, vencimento: '2026-12-01', imovelId: im.body.id, pagador: 'Cliente X', beneficiario: 'Prospecção Brasil' },
  });
  assert.equal(l.status, 201);
  assert.equal(l.body.pagador, 'Cliente X');

  // Edição permitida enquanto previsto
  const ed = await req('PUT', `/api/financeiro/lancamentos/${l.body.id}`, {
    token, body: { tipo: 'receita', categoria: 'comissao', descricao: 'Comissão PB v2', valor: 55000, imovelId: im.body.id },
  });
  assert.equal(ed.status, 200);
  assert.equal(Number(ed.body.valor), 55000);

  // Categoria imposto aceita; pagador inválido não quebra
  const imp = await req('POST', '/api/financeiro/lancamentos', {
    token, body: { tipo: 'despesa', categoria: 'imposto', descricao: 'Imposto', valor: 3000, imovelId: im.body.id },
  });
  assert.equal(imp.status, 201);

  // Duplicar gera cópia prevista sem baixa
  const dup = await req('POST', `/api/financeiro/lancamentos/${l.body.id}/duplicar`, { token, body: {} });
  assert.equal(dup.status, 201);
  assert.equal(dup.body.status, 'previsto');
  assert.equal(Number(dup.body.valor), 55000);

  // Resultado por imóvel: bruta 110000 − despesas 3000 − impostos 3000 − repasses 0 = 104000? não:
  // imposto é despesa E imposto (conta nas duas colunas, fórmula subtrai via categoria)
  const res = await req('GET', '/api/financeiro/resumo', { token });
  const row = res.body.porImovel.find(p => p.imovel?.id === im.body.id);
  assert.ok(row, 'imóvel presente no resultado');
  assert.equal(row.receita, 110000);
  assert.equal(row.impostos, 3000);
  assert.equal(row.comissaoLiquida, row.receita - row.despesa - row.impostos - row.repasses);
  assert.equal(row.situacao, 'pendente');

  // Após baixar tudo, situação vira concluído e edição é bloqueada
  await req('POST', `/api/financeiro/lancamentos/${l.body.id}/baixar`, { token, body: {} });
  await req('POST', `/api/financeiro/lancamentos/${dup.body.id}/baixar`, { token, body: {} });
  await req('POST', `/api/financeiro/lancamentos/${imp.body.id}/baixar`, { token, body: {} });
  const res2 = await req('GET', '/api/financeiro/resumo', { token });
  assert.equal(res2.body.porImovel.find(p => p.imovel?.id === im.body.id).situacao, 'concluido');
  assert.equal((await req('PUT', `/api/financeiro/lancamentos/${l.body.id}`, { token, body: { tipo: 'receita', categoria: 'comissao', descricao: 'x', valor: 1 } })).status, 409);
});

test('oportunidades: modalidade validada', async () => {
  const { body: { token } } = await login();
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Mod', cidade: 'Rio de Janeiro' } });
  const em = await req('POST', '/api/empresas', { token, body: { nome: 'Empresa Modalidade' } });
  assert.equal((await req('POST', '/api/oportunidades', { token, body: { imovelId: im.body.id, empresaId: em.body.id, modalidade: 'invalida' } })).status, 400);
  const ok = await req('POST', '/api/oportunidades', { token, body: { imovelId: im.body.id, empresaId: em.body.id, modalidade: 'expansao_redes' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.modalidade, 'expansao_redes');
  const up = await req('PUT', `/api/oportunidades/${ok.body.id}`, { token, body: { modalidade: 'passagem_ponto' } });
  assert.equal(up.body.modalidade, 'passagem_ponto');
});

test('documentos e inteligencia: listagem e política por papel', async () => {
  const { body: { token } } = await login();
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Docs', cidade: 'Rio de Janeiro' } });
  await req('POST', `/api/imoveis/${im.body.codigo}/documentos`, { token, body: { tipo: 'planta', nome: 'Planta pública', url: 'https://example.test/planta.pdf' } });
  await req('POST', `/api/imoveis/${im.body.codigo}/documentos`, { token, body: { tipo: 'doc_locatario', nome: 'Doc privado', url: 'https://example.test/priv.pdf' } });

  const all = await req('GET', '/api/documentos', { token });
  assert.ok(all.body.length >= 2);

  // Comercial vê apenas tipos públicos
  await req('POST', '/api/usuarios', { token, body: { nome: 'Comercial Docs', email: 'docs@teste.dev', senha: 'senha12345', role: 'comercial' } });
  const t = await login('docs@teste.dev', 'senha12345');
  const com = await req('GET', '/api/documentos', { token: t.body.token });
  assert.ok(com.body.every(d => d.tipo !== 'doc_locatario'), 'comercial não vê docs privados');

  const intel = await req('GET', '/api/inteligencia', { token });
  assert.equal(intel.status, 200);
  assert.ok(Array.isArray(intel.body));
});

test('documento de inteligência: A4 paisagem, auth e seções', async () => {
  const { body: { token } } = await login();
  const im = await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Geo', numero: '10', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ' } });
  const analise = await req('POST', `/api/imoveis/${im.body.codigo}/analise`, { token });
  assert.equal(analise.status, 200);

  assert.equal((await req('GET', `/inteligencia/${analise.body.id}`)).status, 401);
  const arquivoToken = (await req('GET', '/api/auth/token-arquivo', { token })).body.token;
  assert.equal((await req('GET', `/inteligencia/99999?token=${token}`)).status, 401);
  assert.equal((await req('GET', `/inteligencia/99999?token=${arquivoToken}`)).status, 404);

  const doc = await req('GET', `/inteligencia/${analise.body.id}?token=${arquivoToken}`);
  assert.equal(doc.status, 200);
  assert.match(doc.body, /size:297mm 210mm/);
  assert.match(doc.body, /FLASH DE MERCADO/);
  assert.match(doc.body, /Critério de classificação social/);
  assert.match(doc.body, /Domicílios por classe social/);
  assert.match(doc.body, /Evolução populacional e faixa etária|Pirâmide etária/);
  assert.doesNotMatch(doc.body, /Censo( Demográfico)? 2010|sob levantamento/i);
  // cada folha é uma <article class="sheet"> e a barra de ferramentas informa o mesmo total
  const folhas = (doc.body.match(/<article class="sheet/g) || []).length;
  assert.equal(Number(/(\d+) folhas/.exec(doc.body)[1]), folhas);
  // sem serviço de mapas (testes não chamam a rede), a seção de entorno é omitida e a omissão é registrada
  assert.doesNotMatch(doc.body, /O que existe ao redor do ponto/);
  assert.match(doc.body, /Seção omitida:<\/strong> entorno da rua/);
  assert.match(doc.body, /Rua Geo/);
});

test('demandas: vários briefings por empresa, validação e acompanhamento de operações', async () => {
  const empresa = (await req('POST','/api/empresas',{token,body:{nome:'Rede demandas',razaoSocial:'Rede Demandas Ltda',endereco:'Rua das lojas, 10'}})).body;
  assert.equal(empresa.razaoSocial,'Rede Demandas Ltda');
  const create = body => req('POST','/api/demandas',{token,body:{empresaId:empresa.id,titulo:'Expansão RJ',tipo:'locacao',...body}});
  assert.equal((await create({areaMinima:200,areaMaxima:100})).status,400);
  assert.equal((await create({unidades:1.5})).status,400);
  assert.equal((await create({inicioEm:'2026-02-30'})).status,400);
  const a=await create({areaMinima:100,areaMaxima:300,cdu:12000,luvas:5000,vagasMinimas:4,regioesInteresse:'Méier'});
  const b=await create({titulo:'Expansão Oeste',regioesInteresse:'Campo Grande'});
  assert.equal(a.status,200);assert.equal(b.status,200);assert.notEqual(a.body.id,b.body.id);
  assert.equal((await req('GET','/api/demandas')).status,401);
  assert.equal((await req('POST','/api/imoveis',{token,body:{endereco:'Vagas inválidas',cidade:'RJ',vagas:1.5}})).status,400);
  const imovel=(await req('POST','/api/imoveis',{token,body:{endereco:'Rua demanda',cidade:'Rio de Janeiro',vagas:4,luvas:1000,acessibilidade:'Rampa'}})).body;
  const op=await req('POST','/api/oportunidades',{token,body:{imovelId:imovel.id,empresaId:empresa.id,demandaId:a.body.id,modalidade:'venda_ativo',finalidade:'expansao_redes'}});
  assert.equal(op.status,200);assert.equal(op.body.demanda.id,a.body.id);
  assert.equal((await req('PUT',`/api/oportunidades/${op.body.id}`,{token,body:{etapa:'visita'}})).status,200);
  const history=await req('GET',`/api/demandas/${a.body.id}`,{token});assert.equal(history.body.atividades.length,2);assert.equal(history.body.oportunidades[0].etapa,'visita');
  const other=(await req('POST','/api/empresas',{token,body:{nome:'Outra rede'}})).body;
  assert.equal((await req('POST','/api/oportunidades',{token,body:{imovelId:imovel.id,empresaId:other.id,demandaId:a.body.id}})).status,400);
  assert.equal((await req('PUT',`/api/demandas/${a.body.id}`,{token,body:{empresaId:other.id}})).status,400);
  assert.equal((await req('POST',`/api/demandas/${a.body.id}/documentos`,{token,body:{nome:'Contrato',url:'javascript:alert(1)'}})).status,400);
  assert.equal((await req('POST',`/api/demandas/${a.body.id}/documentos`,{token,body:{nome:'Briefing',tipo:'briefing',url:'https://example.com/briefing'}})).status,200);
  assert.equal((await req('POST','/api/propostas',{token,body:{empresaId:empresa.id,demandaId:a.body.id,honorariosProspeccao:'R$ 10.000,00'}})).status,200);
  assert.equal((await req('DELETE',`/api/empresas/${empresa.id}`,{token})).status,409);
});

test('glossário e benchmark: conteúdo dos PDFs, edição persistente e validação', async () => {
  assert.equal((await req('GET','/api/glossario')).status,401);
  const g=await req('GET','/api/glossario',{token});assert.equal(g.body.length,100);
  assert.equal(g.body.find(t=>t.termo==='Founder').aliases,'fander');
  assert.ok(g.body.find(t=>t.termo==='BTS').significado.includes('ocupante'));
  assert.equal((await req('POST','/api/glossario',{token,body:{termo:'BTS',categoria:'Duplicado',significado:'Duplicado'}})).status,409);
  assert.equal((await req('POST','/api/glossario',{token,body:{termo:'bts',categoria:'Duplicado',significado:'Duplicado'}})).status,409);
  const term=await req('POST','/api/glossario',{token,body:{termo:'Test term',categoria:'Expansão',significado:'Um conceito novo',revisadoEm:'2026-10-05'}});assert.equal(term.status,200);
  assert.equal((await req('PUT',`/api/glossario/${term.body.id}`,{token,body:{exemplo:'Um exemplo de aplicação'}})).body.exemplo,'Um exemplo de aplicação');
  const bench=await req('GET','/api/benchmarks',{token});assert.equal(bench.body.length,39);assert.equal(Number(bench.body.find(b=>b.local==='Leblon').valorM2),265.93);
  // levantamento de 30/12/2026: ordem do documento (prime primeiro), situação por linha e locais ainda a levantar sem valor
  assert.deepEqual(bench.body.slice(0,4).map(b=>[b.local,b.grupo]),[['Leblon','prime'],['Duque de Caxias','prime'],['Ipanema','prime'],['Itaguaí','calcadoes']]);
  assert.deepEqual([3,18,18],['prime','calcadoes','demais'].map(g=>bench.body.filter(b=>b.grupo===g).length));
  const campo=bench.body.find(b=>b.local==='Campo Grande');assert.deepEqual([Number(campo.valorM2),Number(campo.minimoM2),Number(campo.maximoM2),campo.situacao],[170,110,220,'Atualizado (ofertas)']);
  const mage=bench.body.find(b=>b.local==='Magé');assert.deepEqual([mage.valorM2,mage.minimoM2,mage.classe,mage.situacao],[null,null,null,'A levantar']);
  assert.equal(bench.body.filter(b=>b.valorM2===null).length,3);assert.equal(bench.body.some(b=>b.local==='Caxias'),false);
  assert.equal((await req('PUT',`/api/benchmarks/${mage.id}`,{token,body:{valorM2:30}})).status,400);
  assert.equal((await req('PUT',`/api/benchmarks/${mage.id}`,{token,body:{valorM2:30,minimoM2:20,maximoM2:40,classe:'C',situacao:'Novo (ofertas)'}})).body.situacao,'Novo (ofertas)');
  assert.equal((await req('PUT',`/api/benchmarks/${bench.body[0].id}`,{token,body:{minimoM2:1000}})).status,400);
  assert.equal((await req('PUT',`/api/benchmarks/${bench.body[0].id}`,{token,body:{fonte:'Revisão local de teste'}})).body.fonte,'Revisão local de teste');
});

test('clientes: bairros de interesse em lista e contagem de ações das operações', async () => {
  const empresa = (await req('POST', '/api/empresas', { token, body: { nome: 'Rede bairros', areaMinima: 80, areaMaxima: 200, regioesInteresse: 'Méier; Tijuca' } })).body;
  const imovel = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua bairros', bairro: 'Méier', cidade: 'Rio de Janeiro', areaTotal: 120 } })).body;
  assert.equal((await req('POST', '/api/oportunidades', { token, body: { imovelId: imovel.id, empresaId: empresa.id, modalidade: 'locacao_direta' } })).status, 200);
  // a mesma empresa não é apresentada duas vezes ao mesmo imóvel
  assert.equal((await req('POST', '/api/oportunidades', { token, body: { imovelId: imovel.id, empresaId: empresa.id } })).status, 409);
  const lista = (await req('GET', '/api/empresas', { token })).body;
  const e = lista.find((x) => x.id === empresa.id);
  assert.equal(e.regioesInteresse, 'Méier; Tijuca');
  assert.equal(e._count.oportunidades, 1);
  // a lista de imóveis não calcula mais demandas compatíveis
  const imoveis = (await req('GET', '/api/imoveis', { token })).body;
  assert.equal(Object.hasOwn(imoveis.find((i) => i.id === imovel.id), 'demandasCompativeis'), false);
});

test('auditoria 3: permissões, validação, API pública e sessão', async () => {
  const post = (path, body, t = token) => req('POST', path, { token: t, body });
  const put = (path, body, t = token) => req('PUT', path, { token: t, body });
  const im = (await post('/api/imoveis', { endereco: 'Rua auditoria', cidade: 'Rio', tipo: 'passagem_ponto', valorPonto: 90000, luvas: 5000, proprietario: 'Fulano', observacoes: 'interno', restricoesUso: 'sigilo' })).body;
  assert.equal(im.tipo, 'passagem_ponto');

  // C08/C10: edição valida e registro inexistente é 404
  assert.equal((await put('/api/imoveis/999999', { titulo: 'a' })).status, 404);
  for (const body of [{ areaTotal: 'abc' }, { aluguel: -1 }, { status: 'qualquer' }, { tipo: 'permuta' }, { endereco: '' }, { googleMapsUrl: 'javascript:alert(1)' }]) {
    assert.equal((await put(`/api/imoveis/${im.codigo}`, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await put(`/api/imoveis/${im.codigo}`, { latitude: -22.9, longitude: -43.2, categoria: '' })).status, 200);

  // C04: link de documento só http(s)
  assert.equal((await post(`/api/imoveis/${im.codigo}/documentos`, { nome: 'x', url: 'javascript:alert(1)', tipo: 'planta' })).status, 400);
  assert.equal((await post(`/api/imoveis/${im.codigo}/documentos`, { nome: 'x', tipo: 'planta' })).status, 400);
  assert.equal((await post('/api/imoveis/999999/documentos', { nome: 'x', url: 'https://a.b' })).status, 404);
  assert.equal((await post(`/api/imoveis/${im.codigo}/documentos`, { nome: 'Planta', url: 'https://a.b/p', tipo: 'planta' })).status, 200);

  // C03: API pública só devolve a lista permitida
  const pub = (await req('GET', `/api/public/imoveis/${im.codigo}`)).body;
  for (const k of ['luvas', 'valorPonto', 'restricoesUso', 'infraestrutura', 'proprietarioId', 'parceiroId', 'proprietario', 'observacoes', 'analises', 'googleDriveUrl']) {
    assert.equal(k in pub, false, k);
  }
  assert.equal(pub.codigo, im.codigo);
  assert.equal(pub.documentos.length, 1);

  // C09: perfil validado; admin não remove o próprio acesso
  const c = (await post('/api/usuarios', { nome: 'Comercial A3', email: 'a3@teste.dev', senha: '12345678', role: 'comercial' })).body;
  assert.equal((await post('/api/usuarios', { nome: 'X', email: 'x3@teste.dev', senha: '12345678', role: 'superuser' })).status, 400);
  assert.equal((await put(`/api/usuarios/${c.id}`, { role: 'superuser' })).status, 400);
  assert.equal((await put('/api/usuarios/99999', { nome: 'x' })).status, 404);
  const me = (await req('GET', '/api/auth/me', { token })).body;
  assert.equal((await put(`/api/usuarios/${me.id}`, { role: 'comercial' })).status, 400);
  assert.equal((await put(`/api/usuarios/${me.id}`, { ativo: false })).status, 400);

  // C02: comercial não exclui cadastros nem operações
  let ct = (await login('a3@teste.dev', '12345678')).body.token;
  const emp = (await post('/api/empresas', { nome: 'Empresa A3' })).body;
  const op = await post('/api/oportunidades', { imovelId: im.id, empresaId: emp.id });
  assert.equal(op.status, 200);
  assert.equal((await req('DELETE', `/api/imoveis/${im.codigo}`, { token: ct })).status, 403);
  assert.equal((await req('DELETE', `/api/empresas/${emp.id}`, { token: ct })).status, 403);
  assert.equal((await req('DELETE', `/api/oportunidades/${op.body.id}`, { token: ct })).status, 403);

  // C11: mesma apresentação não duplica
  assert.equal((await post('/api/oportunidades', { imovelId: im.id, empresaId: emp.id })).status, 409);
  assert.equal((await req('DELETE', '/api/oportunidades/99999', { token })).status, 404);
  assert.equal((await req('DELETE', `/api/oportunidades/${op.body.id}`, { token })).status, 200);

  // C06: trocar a senha derruba o token antigo e devolve um novo
  await new Promise((r) => setTimeout(r, 1100));
  const troca = await post('/api/auth/trocar-senha', { atual: '12345678', nova: '87654321' }, ct);
  assert.equal(troca.status, 200);
  assert.equal((await req('GET', '/api/auth/me', { token: troca.body.token })).status, 200);
  assert.equal((await req('GET', '/api/auth/me', { token: ct })).status, 401);
});

test('imóvel: composição de áreas, link do Maps automático e galeria pública', async () => {
  const criado = await req('POST', '/api/imoveis', { token, body: {
    endereco: 'Rua das Áreas', numero: '10', bairro: 'Centro', cidade: 'Rio de Janeiro', areaTotal: 350,
    areas: [{ nome: 'Térreo', area: 200 }, { nome: '2º piso', area: '120' }, { nome: 'Jirau', area: 30 }, { nome: '', area: '' }],
  } });
  assert.equal(criado.status, 200);
  assert.deepEqual(criado.body.areas.map((a) => [a.nome, Number(a.area)]), [['Térreo', 200], ['2º piso', 120], ['Jirau', 30]]);
  assert.equal(Number(criado.body.jirau), 30);
  assert.match(criado.body.googleMapsUrl, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Rua%20das%20%C3%81reas%2C%2010/);
  const codigo = criado.body.codigo;

  for (const areas of [[{ nome: 'Sem metragem' }], [{ nome: '', area: 10 }], [{ nome: 'Negativa', area: -1 }], 'texto']) {
    assert.equal((await req('PUT', `/api/imoveis/${codigo}`, { token, body: { areas } })).status, 400, JSON.stringify(areas));
  }
  // edição troca a composição inteira e o link acompanha o endereço
  const editado = await req('PUT', `/api/imoveis/${codigo}`, { token, body: { numero: '99', areas: [{ nome: 'Loja', area: 90 }] } });
  assert.deepEqual(editado.body.areas.map((a) => a.nome), ['Loja']);
  assert.equal(editado.body.jirau, null);
  assert.match(editado.body.googleMapsUrl, /%2C%2099/);
  // sem "areas" no corpo a composição é preservada; link colado manualmente também
  const manual = await req('PUT', `/api/imoveis/${codigo}`, { token, body: { googleMapsUrl: 'https://maps.app.goo.gl/abc', numero: '5' } });
  assert.equal(manual.body.areas.length, 1);
  assert.equal(manual.body.googleMapsUrl, 'https://maps.app.goo.gl/abc');
  assert.equal((await req('GET', `/api/imoveis/${codigo}`, { token })).body.areas.length, 1);
  assert.deepEqual((await req('GET', `/api/public/imoveis/${codigo}`)).body.areas, [{ nome: 'Loja', area: '90' }]);

  const galeria = await fetch(`${getBase()}/apresentacao/imoveis/${codigo}/fotos`);
  assert.equal(galeria.status, 200);
  assert.match(await galeria.text(), /ainda não tem fotos/);
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/999999/fotos`)).status, 404);
});

test('apresentação: mapa ao lado da foto quando há coordenadas; sem luvas', async () => {
  const im = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua do Mapa', cidade: 'Rio de Janeiro', cdu: 30000, luvas: 9000, latitude: -22.9068, longitude: -43.1729 } })).body;
  const html = await (await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}`)).text();
  assert.match(html, /class="hero-row has-map"/);
  assert.equal((html.match(/tile\.openstreetmap\.org\/16\//g) || []).length, 15);
  assert.match(html, /<b>CDU<\/b><small>Direito de uso · CAPEX<\/small>/);
  assert.doesNotMatch(html, /Luvas/);
  const semCoord = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua sem mapa', cidade: 'Rio de Janeiro' } })).body;
  assert.match(await (await fetch(`${getBase()}/apresentacao/imoveis/${semCoord.codigo}`)).text(), /class="hero-row"/);
});

test('inteligência: Censo 2022 por bairro, entorno da rua e documento sem campos vazios', () => {
  const censo2022 = require('../src/services/censo2022');
  const { resumir } = require('../src/services/entorno');
  const { renderInteligencia } = require('../src/templates/inteligencia');

  const rio = censo2022.municipio(3304557);
  assert.equal(rio.populacao, 6211223);
  const centro = censo2022.bairro(3304557, 'centro');
  assert.equal(centro.populacao, 23774);
  assert.equal(centro.rendaMediana, 3000);
  assert.equal(centro.faixas.length, censo2022.FAIXAS.length);
  assert.equal(censo2022.bairro(3304557, 'Tijúca').nome, 'Tijuca');
  // "Barra" casa com mais de um bairro: sem palpite
  assert.equal(censo2022.bairro(3304557, 'Barra'), null);
  assert.equal(censo2022.bairro(3304557, 'Bairro que não existe'), null);

  const geo = { lat: -22.9036, lon: -43.1739 };
  const perto = (dLat, tags, type = 'node') => ({ type, lat: geo.lat + dLat, lon: geo.lon, tags });
  const ent = resumir([
    perto(0.0003, { amenity: 'restaurant', name: 'Bistrô', 'addr:street': 'Rua da Assembléia' }),
    perto(0.003, { shop: 'supermarket', name: 'Mercado A' }),
    perto(0.006, { shop: 'supermarket', name: 'Mercado B' }),
    perto(0.002, { highway: 'bus_stop' }),
    perto(0.001, { railway: 'station', name: 'Carioca' }),
    perto(0.001, { amenity: 'bench' }),
    { type: 'way', center: geo, tags: { highway: 'pedestrian', name: 'Rua da Assembléia' } },
  ], geo, { endereco: 'Rua da Assembleia' });
  const linha = (rotulo) => ent.linhas.find((l) => l.rotulo.startsWith(rotulo));
  assert.deepEqual([linha('Supermercados').r500, linha('Supermercados').r1000], [1, 2]);
  assert.equal(linha('Alimentação').r500, 1);
  assert.equal(ent.total1000, 3);
  assert.equal(ent.transporte[0].r500, 1);
  assert.equal(ent.via.tipo, 'Calçadão (pedestres)');
  assert.deepEqual(ent.destaques.map((d) => d.nome), ['Carioca', 'Mercado A']);
  assert.deepEqual(ent.naRua.map((n) => n.nome), ['Bistrô']);

  const imovel = { codigo: 'PB-T', endereco: 'Rua da Assembleia', numero: '58', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ', tipo: 'locacao', status: 'disponivel' };
  const analise = { score: 70, resumo: 'ok', criadoEm: new Date(), conteudoJson: '{}' };
  const html = renderInteligencia(imovel, analise, { censo: { municipio: rio, bairro: centro, temBairros: true }, entorno: ent, geo, fonte: 'x' });
  assert.match(html, /Bairro Centro/);
  assert.match(html, /23\.774/);
  assert.match(html, /Renda — Censo IBGE Atualizado/);
  assert.match(html, /Carioca/);
  assert.match(html, /Leitura dos dados/);
  assert.doesNotMatch(html, /undefined|NaN/);
  // bairro fora da base: documento explica e segue só com o município
  const semBairro = renderInteligencia({ ...imovel, bairro: 'Xyz' }, analise, { censo: { municipio: rio, bairro: null, temBairros: true }, entorno: null, geo: null, fonte: 'x' });
  assert.match(semBairro, /Bairro não identificado/);
  assert.doesNotMatch(semBairro, /O que existe ao redor do ponto/);
  assert.match(semBairro, /Seção omitida:<\/strong> entorno da rua/);
  assert.doesNotMatch(semBairro, /undefined|NaN/);
});

test('modelos de contrato: todos leem, só admin mantém, arquivo enviado e restrito', async () => {
  const enviar = (campos, { t = token, metodo = 'POST', caminho = '/api/modelos-contrato', nome = 'locação.docx' } = {}) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.append(k, v);
    if (nome) fd.append('arquivo', new Blob(['modelo']), nome);
    return fetch(`${getBase()}${caminho}`, { method: metodo, headers: { Authorization: `Bearer ${t}` }, body: fd }).then(async r => ({ status: r.status, body: await r.json() }));
  };
  assert.equal((await enviar({ nome: 'Sem arquivo' }, { nome: null })).status, 400);
  assert.equal((await enviar({ categoria: 'locacao' })).status, 400);
  assert.equal((await enviar({ nome: 'X', categoria: 'inventada' })).status, 400);
  assert.equal((await enviar({ nome: 'X' }, { nome: 'virus.exe' })).status, 400);
  const ok = await enviar({ nome: ' Locação comercial ', categoria: 'locacao' });
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.nome, ok.body.arquivoNome, ok.body.url], ['Locação comercial', 'locação.docx', null]);
  await req('POST', '/api/usuarios', { token, body: { nome: 'Comercial MC', email: 'mc@teste.dev', senha: '12345678', role: 'comercial' } });
  const ct = (await login('mc@teste.dev', '12345678')).body.token;
  assert.equal((await req('GET', '/api/modelos-contrato', { token: ct })).body.length, 1);
  assert.equal((await enviar({ nome: 'Y' }, { t: ct })).status, 403);
  // Arquivo só com sessão
  assert.equal((await fetch(`${getBase()}/uploads/${ok.body.arquivo}`)).status, 401);
  assert.equal((await fetch(`${getBase()}/uploads/${ok.body.arquivo}`, { headers: { Authorization: `Bearer ${ct}` } })).status, 200);
  assert.equal((await req('DELETE', `/api/modelos-contrato/${ok.body.id}`, { token: ct })).status, 403);
  const editado = await enviar({ descricao: 'Padrão 2026' }, { metodo: 'PUT', caminho: `/api/modelos-contrato/${ok.body.id}`, nome: 'nova.pdf' });
  assert.deepEqual([editado.body.descricao, editado.body.arquivoNome], ['Padrão 2026', 'nova.pdf']);
  assert.equal((await fetch(`${getBase()}/uploads/${ok.body.arquivo}`, { headers: { Authorization: `Bearer ${ct}` } })).status, 404);
  assert.equal((await enviar({ descricao: 'x' }, { metodo: 'PUT', caminho: '/api/modelos-contrato/99999', nome: null })).status, 404);
  assert.equal((await req('DELETE', `/api/modelos-contrato/${ok.body.id}`, { token })).status, 200);
});

test('proposta comercial: campos do modelo, numeração, documento e regras', async () => {
  const empresa = (await req('POST', '/api/empresas', { token, body: { nome: 'Rede Modelo S.A.' } })).body;
  const outra = (await req('POST', '/api/empresas', { token, body: { nome: 'Outra Rede' } })).body;
  const demanda = (await req('POST', '/api/demandas', { token, body: { empresaId: empresa.id, titulo: 'Expansão 2027' } })).body;
  const criar = (body) => req('POST', '/api/propostas', { token, body });
  assert.equal((await criar({ marca: 'Sem cliente' })).status, 400);
  assert.equal((await criar({ empresaId: outra.id, demandaId: demanda.id })).status, 400);
  assert.equal((await criar({ empresaId: empresa.id, data: '2026-02-30' })).status, 400);
  assert.equal((await criar({ empresaId: empresa.id, status: 'inventado' })).status, 400);

  const p = await criar({ empresaId: empresa.id, demandaId: demanda.id, marca: ' Marca <b>X</b> ', areaAtuacao: 'Grande Rio', honorariosProspeccao: 'R$ 10.000,00 por unidade' });
  assert.equal(p.status, 200);
  assert.match(p.body.numero, /^PC-\d{4}-\d{3}$/);
  assert.match(p.body.data, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(p.body.marca, 'Marca <b>X</b>');
  const segunda = await criar({ empresaId: empresa.id });
  assert.notEqual(segunda.body.numero, p.body.numero);
  assert.equal((await req('PUT', `/api/propostas/${segunda.body.id}`, { token, body: { numero: p.body.numero } })).status, 409);
  assert.equal((await req('PUT', `/api/propostas/${p.body.id}`, { token, body: { numero: '' } })).status, 400);
  assert.equal((await req('PUT', `/api/propostas/${p.body.id}`, { token, body: { validade: '30 dias', status: 'enviada' } })).body.validade, '30 dias');
  assert.equal((await req('GET', `/api/propostas?demandaId=${demanda.id}`, { token })).body.length, 1);

  // documento: restrito, com os campos preenchidos e os pendentes destacados como no modelo
  assert.equal((await fetch(`${getBase()}/proposta/${p.body.id}`)).status, 401);
  const arquivoToken = (await req('GET', '/api/auth/token-arquivo', { token })).body.token;
  assert.equal((await fetch(`${getBase()}/proposta/99999?token=${arquivoToken}`)).status, 404);
  const html = await (await fetch(`${getBase()}/proposta/${p.body.id}?token=${arquivoToken}`)).text();
  assert.equal((html.match(/<section class="pg/g) || []).length, 12);
  for (const trecho of ['Assessoria Estratégica de', 'Mensagem da Proposta', 'Fluxo de Aprovação', 'Entregas Previstas', 'Termo de Aceite', 'Rede Modelo S.A.', 'Grande Rio', 'R$ 10.000,00 por unidade', '30 dias', '[CONTRATANTE]', '[QUANTIDADE DE UNIDADES]']) {
    assert.ok(html.includes(trecho), trecho);
  }
  assert.ok(html.includes('Marca &lt;b&gt;X&lt;/b&gt;'));
  assert.ok(!html.includes('[NOME DA EMPRESA CLIENTE]'));

  // empresa com proposta não é excluída; só admin exclui proposta
  assert.equal((await req('DELETE', `/api/empresas/${outra.id}`, { token })).status, 200);
  assert.equal((await req('DELETE', `/api/propostas/${segunda.body.id}`, { token })).status, 200);
});

test('ordem de documentos persiste no detalhe e na apresentação pública', async () => {
  const imovel = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Ordenação de documentos', cidade: 'RJ' } })).body;
  const add = async (tipo, nome) => (await req('POST', `/api/imoveis/${imovel.codigo}/documentos`, { token, body: { tipo, nome, url: 'https://example.com/doc' } })).body;
  const planta = await add('planta', 'Planta Ordem');
  const interno = await add('doc_locatario', 'Interno Ordem');
  const iptu = await add('iptu_doc', 'IPTU Ordem');
  const rota = `/api/imoveis/${imovel.codigo}/documentos/ordem`;
  assert.equal((await req('PUT', rota, { body: { ids: [iptu.id, interno.id, planta.id] } })).status, 401);
  assert.equal((await req('PUT', rota, { token, body: { ids: [iptu.id, planta.id] } })).status, 409);
  assert.equal((await req('PUT', rota, { token, body: { ids: [iptu.id, iptu.id, planta.id] } })).status, 400);
  assert.equal((await req('PUT', rota, { token, body: { ids: [iptu.id, interno.id, planta.id] } })).status, 200);
  const detalhe = (await req('GET', `/api/imoveis/${imovel.codigo}`, { token })).body;
  assert.deepEqual(detalhe.documentos.map(d => d.id), [iptu.id, interno.id, planta.id]);
  const publico = (await req('GET', `/api/public/imoveis/${imovel.codigo}`)).body;
  assert.deepEqual(publico.documentos.map(d => d.id), [iptu.id, planta.id]);
  const html = (await req('GET', `/apresentacao/imoveis/${imovel.codigo}`)).body;
  assert.ok(html.indexOf('IPTU Ordem') < html.indexOf('Planta Ordem'));
  assert.doesNotMatch(html, /Interno Ordem/);
  const outro = await add('outro', 'Outro Ordem');
  assert.deepEqual((await req('GET', `/api/imoveis/${imovel.codigo}`, { token })).body.documentos.map(d => d.id), [iptu.id, interno.id, planta.id, outro.id]);
});

test('documentos do imóvel: RGI, regimento e DWG; só os tipos públicos vão à apresentação', async () => {
  const im = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua dos Docs', cidade: 'Rio de Janeiro' } })).body;
  const enviar = (rota, arquivo, tipo, mime) => {
    const fd = new FormData();
    fd.append('tipo', tipo);
    fd.append('nome', `Arq ${tipo}`);
    fd.append(rota.endsWith('fotos') ? 'fotos' : 'arquivo', new Blob(['conteudo'], { type: mime }), arquivo);
    return fetch(`${getBase()}/api/imoveis/${im.codigo}/${rota}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  };
  const link = (tipo) => req('POST', `/api/imoveis/${im.codigo}/documentos`, { token, body: { tipo, nome: `Link ${tipo}`, url: `https://exemplo.com/${tipo}` } });

  // tipos novos aceitos; o antigo "rig" (erro de digitação) não existe mais
  for (const tipo of ['rgi', 'habite_se', 'regimento', 'dwg', 'convencao', 'doc_locatario', 'outro']) assert.equal((await link(tipo)).status, 200, tipo);
  assert.equal((await link('rig')).status, 400);
  const doc = (await link('outro')).body;
  const renomeado = await req('PATCH', `/api/imoveis/${im.codigo}/documentos/${doc.id}`, { token, body: { nome: 'Documento renomeado' } });
  assert.equal(renomeado.body.nome, 'Documento renomeado');
  assert.equal((await req('PATCH', `/api/imoveis/${im.codigo}/documentos/${doc.id}`, { token, body: { nome: '  ' } })).status, 400);

  // DWG sobe como documento (octet-stream ou tipo do AutoCAD), mas não como foto, e outros executáveis não passam
  assert.equal((await enviar('documentos', 'planta.dwg', 'dwg', 'application/octet-stream')).status, 200);
  assert.equal((await enviar('documentos', 'planta2.DWG', 'dwg', 'image/vnd.dwg')).status, 200);
  assert.equal((await enviar('fotos', 'planta.dwg', 'dwg', 'application/octet-stream')).status, 400);
  assert.equal((await enviar('documentos', 'virus.exe', 'outro', 'application/octet-stream')).status, 400);

  // RGI, regimento e DWG são públicos; documentação do locatário permanece interna
  const publicos = (await req('GET', `/api/public/imoveis/${im.codigo}`)).body.documentos.map((d) => d.tipo).sort();
  assert.deepEqual(publicos, ['convencao', 'dwg', 'dwg', 'dwg', 'habite_se', 'outro', 'outro', 'regimento', 'rgi']);
  // RGI e Habite-se são documentos independentes: cada um com o seu cartão e o seu rótulo na apresentação
  const pagina = await (await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}`)).text();
  assert.match(pagina, /<small>RGI<\/small>/);
  assert.match(pagina, /<small>Habite-se<\/small>/);
  assert.doesNotMatch(pagina, /RGI \/ Habite-se/);
});

test('apresentação: observações públicas ficam na 2ª folha e são escapadas', () => {
  const { renderApresentacao } = require('../src/templates/apresentacao');
  const base = { id: 8, codigo: 'PB-OBS', endereco: 'Rua das Flores', cidade: 'Rio de Janeiro', tipo: 'locacao', status: 'disponivel', criadoEm: '2026-10-01', fotos: [], documentos: [{ tipo: 'planta', nome: 'Planta', url: 'https://example.com/planta' }] };
  const html = renderApresentacao({ ...base, observacoes: 'Primeira linha\n<script>teste</script>' }, 'data:image/png;base64,AAAA', { completa: true });
  const [primeira, detalhes] = html.split('<article class="sheet details"');
  // os documentos técnicos ficam na 1ª folha; as observações, na 2ª
  assert.match(primeira, /<section class="documents"/);
  assert.doesNotMatch(detalhes, /<section class="documents"/);
  assert.ok(detalhes.indexOf('<section class="observacoes"') < detalhes.indexOf('<section class="contact'));
  assert.match(detalhes, /Primeira linha\n&lt;script&gt;teste&lt;\/script&gt;/);
  assert.doesNotMatch(detalhes, /<script>teste<\/script>/);
  const semDocumentos = renderApresentacao({ ...base, documentos: [], observacoes: 'Observação sem documentos' }, 'data:image/png;base64,AAAA', { completa: true });
  assert.match(semDocumentos, /<article class="sheet details"[\s\S]*Observação sem documentos/);
  const semObservacoes = renderApresentacao({ ...base, observacoes: '   ' }, 'data:image/png;base64,AAAA', { completa: true });
  assert.doesNotMatch(semObservacoes, /<section class="observacoes"/);
});

test('apresentação: documentos no rodapé da 1ª folha, indicadores na 2ª e QR code no cabeçalho', () => {
  const { renderApresentacao } = require('../src/templates/apresentacao');
  const imovel = { codigo: 'PB-IND', titulo: 'Loja teste', endereco: 'Rua A', numero: '1', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ', tipo: 'locacao', status: 'disponivel', aluguel: 10000, areaTotal: 100, criadoEm: '2026-10-01', fotos: [], documentos: [{ tipo: 'inteligencia', nome: 'IMG_1.pdf', url: 'https://example.com/flash' }] };
  const contexto = {
    bairro: { nome: 'Centro', populacao: 23774, rendaMedia: 4195.82, domiciliosOcupados: 12996 },
    entorno: { total500: 393, total1000: 393, destaques: [{ rotulo: 'Banco', nome: 'Itaú', dist: 180 }] },
  };
  const html = renderApresentacao(imovel, 'data:image/png;base64,AAAA', { contexto });
  const [primeira, segunda] = html.split('<article class="sheet details"');
  const cabecalho = primeira.match(/<header class="document-header banner">[\s\S]*?<\/header>/)[0];

  assert.match(cabecalho, /class="qr"/);
  assert.match(cabecalho, /QR code para abrir a localização/);
  assert.doesNotMatch(primeira.replace(cabecalho, ''), /class="qr"/);
  const rodape = primeira.match(/<div class="first-foot">([\s\S]*)<\/div>\s*<\/article>/)[1];
  // troca de posições: documentos técnicos no rodapé da 1ª folha; indicadores na 2ª, depois do entorno
  assert.match(rodape, /Documentos técnicos para consulta/);
  assert.match(rodape, /<strong>Flash de Mercado<\/strong>/);
  assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>/, ''), /Inteligência de mercado/i);
  assert.doesNotMatch(primeira, /Indicadores de Inteligência/);
  assert.match(rodape, /class="document-footer band"/);
  assert.match(segunda, /Indicadores de Inteligência Territorial e Comercial/);
  assert.equal((segunda.match(/<section class="context">[\s\S]*?<\/section>/)[0].match(/<div><span class="small-label">/g) || []).length, 4);
  assert.ok(segunda.indexOf('Infraestrutura Urbana') < segunda.indexOf('Indicadores de Inteligência'));
  // o título principal não se repete na 2ª folha
  assert.equal((html.match(/Loja teste<\/h1>/g) || []).length, 2);
  assert.doesNotMatch(segunda, /Loja teste/);
  assert.match(segunda, /Informações complementares/);
  assert.doesNotMatch(html, /Contexto do ponto|Fontes: IBGE/);
  // a lista de equipamentos não fica sob os cartões: vai para a seção de infraestrutura da 2ª folha
  assert.doesNotMatch(rodape, /Itaú|class="nearby"/);
  assert.match(segunda, /Infraestrutura Urbana e Equipamentos de Apoio no Entorno[\s\S]*Itaú/);
  // sem dados, não sobra bloco vazio
  const semDados = renderApresentacao({ ...imovel, documentos: [] }, 'data:image/png;base64,AAAA', {}).replace(/<style>[\s\S]*?<\/style>/, '');
  assert.doesNotMatch(semDados, /first-foot|Indicadores de Inteligência|Documentos técnicos/);
});

test('apresentação: ABL só no destaque, descrição sob o título, entorno em 1 km, documentos em grade na 1ª folha e visita no fim da 2ª', () => {
  const { renderApresentacao } = require('../src/templates/apresentacao');
  const base = { id: 9, codigo: 'PB-LAY', titulo: 'Loja layout', endereco: 'Rua B', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ', tipo: 'locacao', status: 'disponivel', aluguel: 10000, areaTotal: 100, areaUtil: 90, peDireito: 4, criadoEm: '2026-10-01' };
  const fotos = Array.from({ length: 8 }, (_, n) => ({ arquivo: `f${n}.jpg`, legenda: `Foto ${n}` }));
  const docs = Array.from({ length: 5 }, (_, n) => ({ tipo: 'planta', nome: `Planta ${n}`, url: `https://x.com/p${n}` }));
  const ctx = { bairro: { nome: 'Centro', populacao: 23774, rendaMedia: 4195.82, domiciliosOcupados: 12996 } };
  const html = renderApresentacao({ ...base, fotos, documentos: docs, descricao: 'Texto <b>do imóvel</b>' }, 'data:image/png;base64,AAAA', { completa: true, contexto: ctx });
  const [primeira, segunda] = html.split('<article class="sheet details"');
  // descrição: logo abaixo do título principal da 1ª folha, sem o subtítulo "Sobre o imóvel" e sem repetir na 2ª
  assert.match(primeira, /<\/h1><p class="lead digital-only">Texto &lt;b&gt;do imóvel&lt;\/b&gt;<\/p>/);
  assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>/, ''), /Sobre o imóvel|class="description"/);
  assert.doesNotMatch(segunda, /Texto &lt;b&gt;/);
  assert.match(primeira, /Área Útil: 90,00 m²/);
  assert.doesNotMatch(html, /Área útil/);
  const corpo = (t) => t.replace(/<style>[\s\S]*?<\/style>/, '');

  // ABL: nome curto, só no destaque; fora de "Características do imóvel"
  assert.match(primeira, /<span class="small-label">ABL<\/span><span class="card-name">Área bruta locável<\/span>/);
  assert.match(primeira, /<span class="small-label">OPEX<\/span><span class="card-name">Custo total de ocupação<\/span>/);
  assert.doesNotMatch(corpo(html), /Custo mensal/);
  assert.doesNotMatch(primeira.match(/Dimensões[\s\S]*?<\/section>/)[0], /ABL/);

  // 2ª folha sem fotos e sem o Flash de Mercado: no lugar, transporte e composição do comércio em 1 km
  assert.equal((segunda.match(/<figure data-foto=/g) || []).length, 0);
  assert.doesNotMatch(segunda, /Ver todas as fotos|class="gallery"/);
  assert.doesNotMatch(corpo(html), /Flash de Mercado/);
  const entorno = { total1000: 101, linhas: [{ rotulo: 'Alimentação (restaurantes, bares, cafés)', r1000: 26 }, { rotulo: 'Farmácias e saúde', r1000: 15 }, { rotulo: 'Outras lojas e serviços', r1000: 60 }], transporte: [{ rotulo: 'Pontos de ônibus', r1000: 7 }, { rotulo: 'Estações de metrô, trem ou VLT', r1000: 0 }], destaques: [{ rotulo: 'Farmácia', nome: 'Pacheco', dist: 100 }] };
  const comEntorno = renderApresentacao({ ...base, fotos, documentos: docs, descricao: 'Texto' }, 'data:image/png;base64,AAAA', { completa: true, contexto: { entorno } }).split('<article class="sheet details"')[1];
  assert.match(corpo(comEntorno), /Comércio, serviços e transporte em 1 km[\s\S]*Pontos de ônibus<\/td><td>7/);
  assert.doesNotMatch(comEntorno, /Total de estabelecimentos/);
  const rosca = comEntorno.match(/<figure class="composicao">[\s\S]*?<\/figure>/)[0];
  assert.match(rosca, /<svg/);
  assert.match(rosca, /Alimentação/);
  assert.match(rosca, /estabelecimentos/);

  // documentos em grade; 6 no papel (resto só na versão digital)
  assert.match(primeira, /class="doc-grid"/);
  assert.equal((primeira.match(/<li class="">/g) || []).length, 5);
  assert.doesNotMatch(segunda, /doc-grid/);
  // blocos dos documentos com o mesmo fundo dos indicadores
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.equal(css.match(/\.doc-grid li \{[^}]*background:(#\w+)/)[1], css.match(/\.context-grid>div \{[^}]*background:(#\w+)/)[1]);

  // visita: no fim da 2ª folha; na 1ª só como faixa do resumo impresso; papel timbrado (faixa verde no cabeçalho e no rodapé) nas duas folhas
  assert.match(primeira, /class="contact visit-resumo"/);
  assert.match(segunda, /<section class="contact ">/);
  assert.ok(segunda.indexOf('class="contact ') > segunda.indexOf('Indicadores de Inteligência Territorial e Comercial'));
  assert.ok(segunda.indexOf('class="contact ') < segunda.indexOf('document-footer band'));
  assert.match(primeira, /document-footer band/);
  assert.match(primeira, /class="document-header banner"/);
  assert.match(segunda.match(/<header[\s\S]*?<\/header>/)[0], /banner slim/);
  assert.equal((html.match(/class="spine"/g) || []).length, 2);
  assert.equal((html.match(/class="sheet-mark"/g) || []).length, 2);
  // documentos: ícone por tipo e título limpo (nome de câmera vira o tipo numerado)
  assert.equal((primeira.match(/class="doc-ico"/g) || []).length, 5);
  // na versão digital fica claro que abre: botão visível, nome acessível e instrução da seção
  assert.equal((primeira.match(/class="doc-abrir digital-only"/g) || []).length, 5);
  assert.match(primeira, /aria-label="Abrir Planta 0 em uma nova aba"/);
  assert.match(primeira, /Toque ou clique em um documento/);
  const camera = renderApresentacao({ ...base, documentos: [{ tipo: 'planta', nome: 'IMG_0371.webp', url: 'https://x.com/a' }, { tipo: 'planta', nome: 'IMG_0372.webp', url: 'https://x.com/b' }, { tipo: 'avcb', nome: 'AVCB 2026', url: 'https://x.com/c' }] }, 'data:image/png;base64,AAAA', { completa: true });
  assert.match(camera, /<strong>Planta do imóvel 1<\/strong><span class="doc-abrir/);
  assert.match(camera, /<strong>Planta do imóvel 2<\/strong><span class="doc-abrir/);
  assert.match(camera, /<strong>AVCB 2026<\/strong><small>AVCB<\/small>/);
  assert.doesNotMatch(camera, /IMG_0371/);

  // sem 2ª folha, a visita fica na 1ª folha como sempre
  const semSegunda = renderApresentacao({ ...base, fotos: [], documentos: [] }, 'data:image/png;base64,AAAA', {});
  assert.doesNotMatch(semSegunda, /class="sheet details"/);
  assert.match(semSegunda, /<section class="contact ">/);
  assert.doesNotMatch(semSegunda, /visit-resumo"/);
});

test('imóvel: coordenadas exatas validadas e usadas no link do Google Maps', async () => {
  const im = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua das Coordenadas', numero: '7', cidade: 'Rio de Janeiro', bairro: 'Centro' } })).body;
  assert.match(im.googleMapsUrl, /query=Rua%20das%20Coordenadas/);
  const put = (body) => req('PUT', `/api/imoveis/${im.codigo}`, { token, body });
  assert.equal((await put({ latitude: 95, longitude: -43 })).status, 400);
  assert.equal((await put({ latitude: -22.9, longitude: 181 })).status, 400);
  assert.equal((await put({ latitude: -22.9068 })).status, 400);
  const ok = await put({ latitude: -22.9068, longitude: -43.1729 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.googleMapsUrl, 'https://www.google.com/maps/search/?api=1&query=-22.9068%2C-43.1729');
  // a apresentação (QR code e mapa) usa o mesmo ponto
  const html = await (await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}`)).text();
  assert.match(html, /query=-22\.9068%2C-43\.1729/);
  assert.match(html, /<figcaption>Localização<span>/);
  // limpar as coordenadas volta ao endereço
  const limpo = await put({ latitude: null, longitude: null });
  assert.match(limpo.body.googleMapsUrl, /query=Rua%20das%20Coordenadas/);
});

test('mapas: Google Geocoding e Static Maps com cache; sem chave cai no OpenStreetMap', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const mapas = require('../src/services/mapas');
  const original = { fetch: global.fetch, chave: process.env.GOOGLE_MAPS_API_KEY, cache: process.env.MAPAS_CACHE_DIR };
  process.env.MAPAS_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-mapas-'));
  const chamadas = [];
  let respostaGeocode = { status: 'OK', results: [{ geometry: { location: { lat: -22.9036, lng: -43.1739 }, location_type: 'ROOFTOP' } }] };
  let tipoImagem = 'image/png';
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('maps.googleapis.com/maps/api/geocode')) { chamadas.push('geocode'); return new Response(JSON.stringify(respostaGeocode), { headers: { 'content-type': 'application/json' } }); }
    if (u.includes('maps.googleapis.com/maps/api/staticmap')) { chamadas.push('static'); assert.match(u, /markers=color%3A0x153c34/); return new Response(Buffer.from('PNGFAKE'), { headers: { 'content-type': tipoImagem } }); }
    if (u.includes('nominatim.openstreetmap.org')) { chamadas.push('osm'); return new Response('[]', { headers: { 'content-type': 'application/json' } }); }
    return original.fetch(url, opts);
  };
  try {
    const imovel = { endereco: 'Rua da Assembleia', numero: '58', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ' };

    // coordenadas cadastradas vencem tudo e não chamam serviço nenhum
    assert.deepEqual(await mapas.geocode({ ...imovel, latitude: -22.1, longitude: -43.2 }), { lat: -22.1, lon: -43.2, fonte: 'cadastro', precisao: 'exata' });
    assert.equal(chamadas.length, 0);

    // com chave: Google, no nível do número, e a segunda busca vem do cache em disco
    process.env.GOOGLE_MAPS_API_KEY = 'chave-de-teste';
    const g = await mapas.geocode(imovel);
    assert.deepEqual([g.lat, g.lon, g.fonte, g.precisao], [-22.9036, -43.1739, 'Google Maps', 'endereco']);
    await mapas.geocode(imovel);
    assert.deepEqual(chamadas, ['geocode']);

    // resultado só de rua/bairro é marcado como aproximado
    respostaGeocode = { status: 'OK', results: [{ geometry: { location: { lat: -22.9, lng: -43.1 }, location_type: 'GEOMETRIC_CENTER' } }] };
    assert.equal((await mapas.geocode({ ...imovel, numero: '999' })).precisao, 'rua');

    // imagem do mapa: uma chamada, depois cache; resposta que não é imagem vira null
    const img = await mapas.mapaEstatico(g);
    assert.equal(img.toString(), 'PNGFAKE');
    await mapas.mapaEstatico(g);
    assert.equal(chamadas.filter((c) => c === 'static').length, 1);
    tipoImagem = 'application/json';
    assert.equal(await mapas.mapaEstatico({ ...g, lat: -20 }), null);
    tipoImagem = 'image/png';

    // rota pública do mapa e documento apontando para ela (imóvel com coordenadas cadastradas)
    const im = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua do Mapa Google', cidade: 'Rio de Janeiro', latitude: -22.95, longitude: -43.2 } })).body;
    const rota = await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}/mapa.png`);
    assert.equal(rota.status, 200);
    assert.equal(rota.headers.get('content-type'), 'image/png');
    assert.equal(await rota.text(), 'PNGFAKE');
    const html = await (await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}`)).text();
    assert.match(html, new RegExp(`src="/apresentacao/imoveis/${im.codigo}/mapa\\.png"`));
    assert.doesNotMatch(html, /tile\.openstreetmap/);

    // sem chave: mapa de tiles do OpenStreetMap e rota da imagem indisponível
    delete process.env.GOOGLE_MAPS_API_KEY;
    assert.equal(await mapas.mapaEstatico(g), null);
    assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}/mapa.png`)).status, 404);
    assert.match(await (await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}`)).text(), /tile\.openstreetmap\.org/);
    assert.equal(await mapas.geocode(imovel), null); // OSM simulado sem resultados
  } finally {
    global.fetch = original.fetch;
    if (original.chave === undefined) delete process.env.GOOGLE_MAPS_API_KEY; else process.env.GOOGLE_MAPS_API_KEY = original.chave;
    if (original.cache === undefined) delete process.env.MAPAS_CACHE_DIR; else process.env.MAPAS_CACHE_DIR = original.cache;
  }
});

test('geocodificação: abreviações do endereço são expandidas antes de buscar no OpenStreetMap', async () => {
  const { expandirAbreviacoes } = require('../src/services/mapas');
  assert.equal(expandirAbreviacoes('Av. Min. Edgard Romero'), 'Avenida Ministro Edgard Romero');
  assert.equal(expandirAbreviacoes('R. Dr. Pereira'), 'Rua Doutor Pereira');
  assert.equal(expandirAbreviacoes('Av Brasil'), 'Avenida Brasil');
  assert.equal(expandirAbreviacoes('Estr. do Pau Ferro'), 'Estrada do Pau Ferro');
  // sem ponto, só o tipo de logradouro no início é expandido; nomes próprios ficam como estão
  assert.equal(expandirAbreviacoes('Rua Min Guimarães'), 'Rua Min Guimarães');
  assert.equal(expandirAbreviacoes('Avenida das Américas'), 'Avenida das Américas');

  // tentativas em ordem: estruturada → original → abreviações expandidas → só a rua (marcada como aproximada)
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const mapas = require('../src/services/mapas');
  const original = { fetch: global.fetch, cache: process.env.MAPAS_CACHE_DIR, chave: process.env.GOOGLE_MAPS_API_KEY };
  process.env.MAPAS_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-osm-'));
  delete process.env.GOOGLE_MAPS_API_KEY;
  const consultas = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (!u.includes('nominatim.openstreetmap.org')) return original.fetch(url, opts);
    const params = new URL(u).searchParams;
    // a primeira tentativa é a busca estruturada (número + logradouro)
    const q = params.get('q') ?? `street=${params.get('street')}`;
    consultas.push(q);
    // só a forma por extenso, sem número, existe no mapa
    const achou = q.startsWith('Avenida Ministro Edgard Romero, Madureira');
    return new Response(JSON.stringify(achou ? [{ lat: '-22.86', lon: '-43.33', type: 'residential', address: { city: 'Rio de Janeiro', suburb: 'Madureira', road: 'Avenida Ministro Edgard Romero' } }] : []), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const imovel = { endereco: 'Av. Min. Edgard Romero', numero: '36', bairro: 'Madureira', cidade: 'Rio de Janeiro', uf: 'RJ' };
    const geo = await mapas.geocode(imovel);
    assert.deepEqual([geo.lat, geo.precisao], [-22.86, 'rua']);
    assert.deepEqual(consultas, ['street=36 Avenida Ministro Edgard Romero', 'Av. Min. Edgard Romero, 36, Madureira, Rio de Janeiro, RJ, Brasil', 'Avenida Ministro Edgard Romero, 36, Madureira, Rio de Janeiro, RJ, Brasil', 'Avenida Ministro Edgard Romero, Madureira, Rio de Janeiro, RJ, Brasil']);
    // resultado guardado: nenhuma consulta nova
    await mapas.geocode(imovel);
    assert.equal(consultas.length, 4);
    // endereço que não existe: não repete a busca a cada visita
    const fantasma = { endereco: 'Rua Que Nao Existe', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ' };
    assert.equal(await mapas.geocode(fantasma), null);
    const antes = consultas.length;
    assert.equal(await mapas.geocode(fantasma), null);
    assert.equal(consultas.length, antes);
  } finally {
    global.fetch = original.fetch;
    if (original.cache === undefined) delete process.env.MAPAS_CACHE_DIR; else process.env.MAPAS_CACHE_DIR = original.cache;
    if (original.chave !== undefined) process.env.GOOGLE_MAPS_API_KEY = original.chave;
  }
});

test('parceiros: consultor (CPF), advogado (OAB), corretor (CRECI-PF), imobiliária (CRECI-PJ) e indicador', async () => {
  const criar = (body) => req('POST', '/api/parceiros', { token, body });
  const msg = async (body) => (await criar(body)).body.error;
  const { registroProfissional } = require('../src/lib/parceiros');

  // tipo obrigatório e só os cinco
  assert.match(await msg({ nome: 'X' }), /Tipo de executivo comercial inválido/);
  assert.match(await msg({ nome: 'X', tipo: 'outro' }), /Tipo de executivo comercial inválido/);

  // executivo comercial: CPF opcional (validado quando informado); sempre pessoa física
  const semCpf = await criar({ nome: 'Ana Sem CPF', tipo: 'consultor' });
  assert.equal(semCpf.status, 200);
  assert.equal(semCpf.body.documento, null);
  assert.equal((await req('PUT', `/api/parceiros/${semCpf.body.id}`, { token, body: { tipo: 'consultor', documento: '' } })).status, 200);
  assert.equal(await msg({ nome: 'Ana Consultora', tipo: 'consultor', documento: '111.444.777-36' }), 'CPF inválido');
  const cons = await criar({ nome: 'Ana Consultora', tipo: 'consultor', tipoPessoa: 'pj', documento: '111.444.777-35', creci: '123', oab: '9' });
  assert.equal(cons.status, 200);
  assert.deepEqual([cons.body.tipoPessoa, cons.body.documento, cons.body.creci, cons.body.oab], ['pf', '11144477735', null, null]);
  assert.equal(registroProfissional(cons.body), '');

  // corretor: CRECI-PF (pessoa física, mesmo se mandarem pj)
  assert.equal((await criar({ nome: 'Corretor A', tipo: 'corretor' })).status, 200);
  assert.match(await msg({ nome: 'Corretor A', tipo: 'corretor', creci: '12345' }), /UF do CRECI/);
  assert.match(await msg({ nome: 'Corretor A', tipo: 'corretor', creci: '12', creciUf: 'RJ' }), /CRECI inválido/);
  const pf = await criar({ nome: ' Maria Corretora ', tipo: 'corretor', tipoPessoa: 'pj', creci: 'CRECI 12.345-F', creciUf: 'rj', documento: '111.444.777-35' });
  assert.equal(pf.status, 200);
  assert.deepEqual([pf.body.nome, pf.body.creci, pf.body.creciUf, pf.body.tipoPessoa], ['Maria Corretora', '12345', 'RJ', 'pf']);
  assert.equal(registroProfissional(pf.body), 'CRECI-PF RJ-12345');

  // imobiliária: CRECI-PJ, sempre pessoa jurídica, com responsável
  assert.equal((await criar({ nome: 'Imob', tipo: 'imobiliaria' })).status, 200);
  const pj = await criar({ nome: 'Imobiliária Centro Ltda', tipo: 'imobiliaria', tipoPessoa: 'pf', creci: '9876', creciUf: 'RJ', documento: '11.222.333/0001-81', responsavel: 'João Responsável' });
  assert.equal(pj.status, 200);
  assert.deepEqual([pj.body.tipoPessoa, pj.body.creci, pj.body.responsavel], ['pj', '9876', 'João Responsável']);
  assert.equal(registroProfissional(pj.body), 'CRECI-PJ RJ-9876');

  // advogado: OAB e UF obrigatórias; sem CRECI
  assert.match(await msg({ nome: 'Dr. Paulo', tipo: 'advogado' }), /número da OAB/);
  assert.match(await msg({ nome: 'Dr. Paulo', tipo: 'advogado', oab: '123456' }), /UF da OAB/);
  const adv = await criar({ nome: 'Dr. Paulo', tipo: 'advogado', oab: 'OAB/RJ 123.456', oabUf: 'RJ', creci: '555', creciUf: 'RJ' });
  assert.deepEqual([adv.body.oab, adv.body.creci, registroProfissional(adv.body)], ['123456', null, 'OAB RJ-123456']);

  // indicador: sem registro profissional, pessoa física ou jurídica; documento conforme a pessoa
  assert.equal(await msg({ nome: 'X', tipo: 'indicador', tipoPessoa: 'pj', documento: '111.444.777-35' }), 'CNPJ inválido');
  const ind = await criar({ nome: 'Indicador PJ', tipo: 'indicador', tipoPessoa: 'pj', creci: '123', creciUf: 'RJ' });
  assert.deepEqual([ind.body.tipoPessoa, ind.body.creci, registroProfissional(ind.body)], ['pj', null, '']);

  // trocar de tipo limpa o registro que não vale mais
  const troca = await req('PUT', `/api/parceiros/${pf.body.id}`, { token, body: { tipo: 'indicador', status: '' } });
  assert.deepEqual([troca.body.tipo, troca.body.creci, troca.body.status], ['indicador', null, 'ativo']);
  assert.equal((await req('PUT', '/api/parceiros/99999', { token, body: { nome: 'x' } })).status, 404);
});

test('apresentação: o vínculo do parceiro (corretor, imobiliária, advogado) não aparece no documento', async () => {
  const p = (await req('POST', '/api/parceiros', { token, body: { nome: 'Maria Corretora', tipo: 'corretor', tipoPessoa: 'pf', creci: '12345', creciUf: 'RJ', telefone: '(21) 99999-0000', email: 'segredo@parceiro.com' } })).body;
  const im = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua dos Vínculos', cidade: 'Rio de Janeiro', descricao: 'Texto', parceiroId: p.id } })).body;
  const html = await (await fetch(`${getBase()}/apresentacao/imoveis/${im.codigo}`)).text();
  assert.doesNotMatch(html, /Maria Corretora|CRECI|class="partner"|99999-0000|segredo@parceiro/);
});

test('proprietário CNPJ: empresa vinculada ao cadastro ou digitada; CPF não guarda empresa', async () => {
  const criar = (body) => req('POST', '/api/proprietarios', { token, body });
  const empresa = (await req('POST', '/api/empresas', { token, body: { nome: 'Grupo Vinculado' } })).body;

  assert.equal((await criar({ nome: 'X', tipoPessoa: 'pj', empresaId: 999999 })).body.error, 'Empresa não encontrada');
  assert.equal((await criar({ nome: 'X', tipoPessoa: 'pj', empresaId: 'abc' })).body.error, 'Empresa inválida');

  const vinculada = (await criar({ nome: 'Resp. Um', tipoPessoa: 'pj', empresaId: empresa.id, empresaNome: 'Grupo Vinculado' })).body;
  assert.deepEqual([vinculada.empresaId, vinculada.empresaNome, vinculada.empresa.nome], [empresa.id, null, 'Grupo Vinculado']);

  const digitada = (await criar({ nome: 'Resp. Dois', tipoPessoa: 'pj', empresaId: null, empresaNome: ' Grupo Avulso ' })).body;
  assert.deepEqual([digitada.empresaId, digitada.empresaNome, digitada.empresa], [null, 'Grupo Avulso', null]);

  const pf = (await criar({ nome: 'Pessoa', tipoPessoa: 'pf', empresaId: empresa.id, empresaNome: 'Ignorada' })).body;
  assert.deepEqual([pf.empresaId, pf.empresaNome], [null, null]);

  const lista = (await req('GET', '/api/proprietarios?q=Grupo%20Vinculado', { token })).body;
  assert.ok(lista.some(p => p.id === vinculada.id && p.empresa.nome === 'Grupo Vinculado'));
  assert.ok((await req('GET', '/api/proprietarios?q=Grupo%20Avulso', { token })).body.some(p => p.id === digitada.id));

  const virouPf = (await req('PUT', `/api/proprietarios/${vinculada.id}`, { token, body: { tipoPessoa: 'pf' } })).body;
  assert.deepEqual([virouPf.empresaId, virouPf.empresa], [null, null]);

  // Excluir a empresa não apaga o cadastro: só desfaz o vínculo
  const outra = (await criar({ nome: 'Resp. Três', tipoPessoa: 'pj', empresaId: empresa.id })).body;
  assert.equal((await req('DELETE', `/api/empresas/${empresa.id}`, { token })).status, 200);
  assert.equal((await req('GET', `/api/proprietarios/${outra.id}`, { token })).body.empresaId, null);
});

test('operador do ponto: mesmo cadastro dos proprietários, com papel, e vínculo próprio no imóvel', async () => {
  const criar = (body) => req('POST', '/api/proprietarios', { token, body });
  assert.equal((await criar({ nome: 'X', papel: 'inventado' })).status, 400);
  assert.equal((await criar({ nome: 'X', tipoPessoa: 'pf', documento: '111.444.777-36' })).body.error, 'CPF inválido');
  assert.equal((await criar({ nome: 'X', tipoPessoa: 'pj', documento: '11.222.333/0001-82' })).body.error, 'CNPJ inválido');

  const dono = (await criar({ nome: ' Dona Maria ', documento: '111.444.777-35', marca: 'ignorada' })).body;
  assert.deepEqual([dono.nome, dono.papel, dono.documento, dono.marca], ['Dona Maria', 'proprietario', '11144477735', null]);
  const op = (await criar({ nome: 'Ponto Alfa Ltda', papel: 'operador', tipoPessoa: 'pj', documento: '11.222.333/0001-81', marca: 'Café Alfa' })).body;
  assert.deepEqual([op.papel, op.marca, op.documento], ['operador', 'Café Alfa', '11222333000181']);

  // filtro por papel
  const operadores = (await req('GET', '/api/proprietarios?papel=operador', { token })).body;
  assert.ok(operadores.length >= 1 && operadores.every((p) => p.papel === 'operador'));

  // cada vínculo exige o papel certo
  const novo = (corpo) => req('POST', '/api/imoveis', { token, body: { endereco: 'Rua do Operador', cidade: 'Rio de Janeiro', tipo: 'passagem_ponto', ...corpo } });
  assert.match((await novo({ operadorId: dono.id })).body.error, /outro papel/);
  assert.match((await novo({ proprietarioId: op.id })).body.error, /outro papel/);
  assert.match((await novo({ operadorId: 999999 })).body.error, /não encontrado/);
  const imovel = (await novo({ operadorId: op.id, proprietarioId: dono.id })).body;
  assert.deepEqual([imovel.operadorId, imovel.proprietarioId], [op.id, dono.id]);
  const detalhe = (await req('GET', `/api/imoveis/${imovel.codigo}`, { token })).body;
  assert.equal(detalhe.operador.nome, 'Ponto Alfa Ltda');
  assert.equal(detalhe.proprietarioRel.nome, 'Dona Maria');
  assert.equal((await req('PUT', `/api/imoveis/${imovel.codigo}`, { token, body: { operadorId: dono.id } })).status, 400);
  assert.equal((await req('PUT', `/api/imoveis/${imovel.codigo}`, { token, body: { operadorId: null } })).body.operadorId, null);

  // contagens e proteção do papel
  const lista = (await req('GET', '/api/proprietarios', { token })).body;
  assert.equal(lista.find((p) => p.id === dono.id)._count.imoveis, 1);
  assert.equal((await req('PUT', `/api/proprietarios/${dono.id}`, { token, body: { papel: 'operador' } })).status, 409);
  const livre = (await criar({ nome: 'Sem vínculo' })).body;
  assert.equal((await req('PUT', `/api/proprietarios/${livre.id}`, { token, body: { papel: 'operador', marca: 'Marca' } })).body.marca, 'Marca');
  assert.equal((await req('PUT', '/api/proprietarios/999999', { token, body: { nome: 'x' } })).status, 404);

  // o público nunca recebe os vínculos
  const publico = (await req('GET', `/api/public/imoveis/${imovel.codigo}`)).body;
  assert.equal('operadorId' in publico || 'operador' in publico || 'proprietarioId' in publico, false);
});

test('ações das operações: acompanhamento da proposta (situação, envio, valor) e etapa acompanhando', async () => {
  const empresa = (await req('POST', '/api/empresas', { token, body: { nome: 'Rede proposta' } })).body;
  const imovel = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua proposta', cidade: 'Rio de Janeiro' } })).body;
  const op = (await req('POST', '/api/oportunidades', { token, body: { imovelId: imovel.id, empresaId: empresa.id } })).body;
  assert.equal(op.propostaStatus, 'sem_proposta');
  const put = (body) => req('PUT', `/api/oportunidades/${op.id}`, { token, body });
  assert.equal((await put({ propostaStatus: 'rascunho' })).status, 400);
  assert.equal((await put({ propostaEnviadaEm: '2026-02-30' })).status, 400);
  assert.equal((await put({ propostaValor: -1 })).status, 400);
  const elab = (await put({ propostaStatus: 'em_elaboracao', propostaValor: 15000.5 })).body;
  assert.equal(elab.etapa, 'apresentado');
  assert.equal(Number(elab.propostaValor), 15000.5);
  // enviada: data de envio preenchida e etapa passa para "proposta"
  const enviada = (await put({ propostaStatus: 'enviada' })).body;
  assert.equal(enviada.etapa, 'proposta');
  assert.match(enviada.propostaEnviadaEm, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(enviada.propostaAtualizadaEm);
  const contra = (await put({ propostaStatus: 'contraproposta', propostaRetornoEm: '2026-11-10', propostaObservacao: 'Pediram carência' })).body;
  assert.equal(contra.etapa, 'negociacao');
  assert.equal(contra.propostaEnviadaEm, enviada.propostaEnviadaEm);
  assert.equal((await put({ propostaStatus: 'recusada' })).body.etapa, 'perdido');
});

test('apresentação em PDF gerado no servidor: A4 exato, 2 folhas (completa) e 1 (resumo)', async (t) => {
  try { await require('playwright-core').chromium.launch().then((b) => b.close()); } catch { return t.skip('Chromium do Playwright não instalado'); }
  const imovel = (await req('POST', '/api/imoveis', { token, body: { codigo: 'PB-PDF', endereco: 'Rua PDF', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ', aluguel: 9000, areaTotal: 120, descricao: 'Loja ampla. '.repeat(80), latitude: -22.9035, longitude: -43.1775 } })).body;
  const baixar = async (q = '') => {
    const r = await fetch(`${getBase()}/apresentacao/imoveis/${imovel.codigo}/pdf${q}`);
    return { status: r.status, tipo: r.headers.get('content-type'), nome: r.headers.get('content-disposition'), pdf: Buffer.from(await r.arrayBuffer()).toString('latin1') };
  };
  const paginas = (pdf) => (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const completa = await baixar();
  assert.equal(completa.status, 200);
  assert.equal(completa.tipo, 'application/pdf');
  assert.match(completa.nome, /Apresentacao-PB-PDF\.pdf/);
  assert.equal(paginas(completa.pdf), 2);
  for (const m of completa.pdf.match(/\/MediaBox\s*\[[^\]]+\]/g)) {
    const [, , w, h] = m.match(/[\d.]+/g).map(Number);
    assert.ok(Math.abs(w - 595.28) < 1 && Math.abs(h - 841.89) < 1, `A4: ${m}`);
  }
  assert.equal(paginas((await baixar('?formato=resumo')).pdf), 1);
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/999999/pdf`)).status, 404);
});

test('exclusões: imóvel, cliente, termo do glossário e lançamento previsto; restrições preservam o histórico', async () => {
  await req('POST', '/api/usuarios', { token, body: { nome: 'Comercial Excl', email: 'excl@teste.dev', senha: 'senha12345', role: 'comercial' } });
  const comercial = (await login('excl@teste.dev', 'senha12345')).body.token;

  // imóvel: só admin; com ação da operação é bloqueado (arquivar como inativo)
  const livre = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Excluir', cidade: 'Rio de Janeiro' } })).body;
  assert.equal((await req('DELETE', `/api/imoveis/${livre.codigo}`, { token: comercial })).status, 403);
  assert.equal((await req('DELETE', `/api/imoveis/${livre.codigo}`, { token })).status, 200);
  assert.equal((await req('GET', `/api/imoveis/${livre.codigo}`, { token })).status, 404);
  const usado = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Histórico', cidade: 'Rio de Janeiro' } })).body;
  const cliente = (await req('POST', '/api/empresas', { token, body: { nome: 'Cliente com histórico' } })).body;
  await req('POST', '/api/oportunidades', { token, body: { imovelId: usado.id, empresaId: cliente.id } });
  const bloqueado = await req('DELETE', `/api/imoveis/${usado.codigo}`, { token });
  assert.equal(bloqueado.status, 409);
  assert.match(bloqueado.body.error, /tem 1 ação da operação no histórico\. Marque-o como inativo/);
  assert.equal((await req('PUT', `/api/imoveis/${usado.codigo}`, { token, body: { status: 'inativo' } })).body.status, 'inativo');
  // já inativo, a mensagem não manda fazer de novo o que já foi feito
  assert.match((await req('DELETE', `/api/imoveis/${usado.codigo}`, { token })).body.error, /Ele já está inativo/);
  // status: em análise e concluído valem; os antigos não
  for (const status of ['em_analise', 'concluido']) assert.equal((await req('PUT', `/api/imoveis/${usado.codigo}`, { token, body: { status } })).body.status, status);
  for (const status of ['negociacao', 'locado', 'vendido']) assert.equal((await req('PUT', `/api/imoveis/${usado.codigo}`, { token, body: { status } })).status, 400);

  // cliente: com ação das operações não sai; sem vínculo, sai
  const bloqueio = await req('DELETE', `/api/empresas/${cliente.id}`, { token });
  assert.equal(bloqueio.status, 409);
  assert.match(bloqueio.body.error, /ações das operações/);
  const avulso = (await req('POST', '/api/empresas', { token, body: { nome: 'Cliente avulso' } })).body;
  assert.equal((await req('DELETE', `/api/empresas/${avulso.id}`, { token })).status, 200);

  // glossário: só admin
  const termo = (await req('POST', '/api/glossario', { token, body: { termo: 'TESTE-EXCL', categoria: 'Teste', significado: 'Para excluir' } })).body;
  assert.equal((await req('DELETE', `/api/glossario/${termo.id}`, { token: comercial })).status, 403);
  assert.equal((await req('DELETE', `/api/glossario/${termo.id}`, { token })).status, 200);
  assert.equal((await req('DELETE', `/api/glossario/${termo.id}`, { token })).status, 404);

  // financeiro: previsto pode ser excluído; pago só estorna
  const lanc = async () => (await req('POST', '/api/financeiro/lancamentos', { token, body: { tipo: 'despesa', categoria: 'taxa', descricao: 'Lançado por engano', valor: 10, vencimento: '2026-11-10' } })).body;
  const previsto = await lanc();
  assert.equal((await req('DELETE', `/api/financeiro/lancamentos/${previsto.id}`, { token })).status, 200);
  const pago = await lanc();
  await req('POST', `/api/financeiro/lancamentos/${pago.id}/baixar`, { token, body: { pagoEm: '2026-11-10', valorPago: 10, formaPagamento: 'pix' } });
  assert.equal((await req('DELETE', `/api/financeiro/lancamentos/${pago.id}`, { token })).status, 409);
});

test('inteligência em PDF gerado no servidor: exige sessão e sai em A4 paisagem', async (t) => {
  try { await require('playwright-core').chromium.launch().then((b) => b.close()); } catch { return t.skip('Chromium do Playwright não instalado'); }
  const im = (await req('POST', '/api/imoveis', { token, body: { codigo: 'PB-IPDF', endereco: 'Rua PDF', cidade: 'Cidade Sem Censo', uf: 'XX' } })).body;
  const analise = (await req('POST', `/api/imoveis/${im.codigo}/analise`, { token })).body;
  assert.equal((await fetch(`${getBase()}/inteligencia/${analise.id}/pdf`)).status, 401);
  const arquivoToken = (await req('GET', '/api/auth/token-arquivo', { token })).body.token;
  const html = await (await fetch(`${getBase()}/inteligencia/${analise.id}?token=${arquivoToken}`)).text();
  const href = html.match(/class="toolbar-pdf" href="([^"]+)"/)?.[1];
  assert.equal(href, `/inteligencia/${analise.id}/pdf?token=${arquivoToken}`);
  const r = await fetch(getBase() + href);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.match(r.headers.get('content-disposition'), /Flash-de-Mercado-PB-IPDF\.pdf/);
  const pdf = Buffer.from(await r.arrayBuffer()).toString('latin1');
  const paginas = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  assert.ok(paginas >= 4, `páginas: ${paginas}`);
  for (const m of pdf.match(/\/MediaBox\s*\[[^\]]+\]/g)) {
    const [, , w, h] = m.match(/[\d.]+/g).map(Number);
    assert.ok(Math.abs(w - 841.89) < 1 && Math.abs(h - 595.28) < 1, `A4 paisagem: ${m}`);
  }
});

test('apresentação: indicadores do rodapé usam o raio de 1 km e trazem o bairro quando há setores censitários', () => {
  const { renderApresentacao } = require('../src/templates/apresentacao');
  const setores = require('../src/services/setores');
  const raio = setores.raio(-22.9025, -43.2795, 1000);
  const base = { id: 7, codigo: 'PB-R5', endereco: 'Rua', bairro: 'Méier', cidade: 'Rio de Janeiro', uf: 'RJ', tipo: 'locacao', status: 'disponivel', criadoEm: '2026-10-01' };
  const html = renderApresentacao(base, 'data:image/png;base64,AAAA', { contexto: { raio, bairro: { nome: 'Méier', populacao: 49828, rendaMedia: 5210, domiciliosOcupados: 20311 } } });
  assert.match(html, /Moradores em 1 km/);
  assert.match(html, /Moradores no bairro[\s\S]*49\.828/);
  assert.match(html, new RegExp(raio.populacao.toLocaleString('pt-BR').replace('.', '\\.')));
  assert.match(renderApresentacao(base, 'data:image/png;base64,AAAA', { contexto: { bairro: { nome: 'Méier', populacao: 49828 } } }), /Moradores no bairro/);
});

test('imóvel: clientes compatíveis por bairro e área, sem quem já recebeu a apresentação', async () => {
  const empresa = async (nome, extra) => (await req('POST', '/api/empresas', { token, body: { nome, ...extra } })).body;
  const imovel = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Compatível', bairro: 'Vila Compatível', cidade: 'Rio de Janeiro', areaTotal: 400 } })).body;
  const total = await empresa('Compat Total', { regioesInteresse: 'Tijuca; Vila Compativel', areaMinima: 300, areaMaxima: 500 });
  const soBairro = await empresa('Compat Bairro', { regioesInteresse: 'Vila Compatível', areaMinima: 800 });
  const semFaixa = await empresa('Compat Sem Faixa', { regioesInteresse: 'Vila Compatível' });
  const jaVisto = await empresa('Compat Já Apresentado', { regioesInteresse: 'Vila Compatível' });
  await empresa('Compat Inativo', { regioesInteresse: 'Vila Compatível', status: 'inativo' });
  await empresa('Compat Fora', { regioesInteresse: 'Bairro Distante Demais', areaMinima: 900 });
  await req('POST', '/api/oportunidades', { token, body: { imovelId: imovel.id, empresaId: jaVisto.id } });

  const r = await req('GET', `/api/imoveis/${imovel.codigo}/clientes-compativeis`, { token });
  assert.equal(r.status, 200);
  const nomes = r.body.clientes.filter(c => c.nome.startsWith('Compat ')).map(c => [c.nome, c.nivel]);
  assert.deepEqual(nomes, [['Compat Total', 'compativel'], ['Compat Sem Faixa', 'parcial']]);
  assert.ok(r.body.compativeis >= 1 && r.body.parciais >= 1);
  assert.equal(r.body.clientes[0].id, total.id);
  assert.ok(!r.body.clientes.some(c => c.id === soBairro.id));
  assert.ok(r.body.clientes.some(c => c.id === semFaixa.id && c.motivo === 'Área de interesse não cadastrada'));

  await req('PUT', `/api/imoveis/${imovel.codigo}`, { token, body: { status: 'concluido' } });
  assert.deepEqual((await req('GET', `/api/imoveis/${imovel.codigo}/clientes-compativeis`, { token })).body, { compativeis: 0, parciais: 0, clientes: [] });
  assert.equal((await req('GET', '/api/imoveis/999999/clientes-compativeis', { token })).status, 404);
});

test('terreno, proposta, origem IA e financeiro por negócio', async () => {
  const post = (path, body) => req('POST', '/api/' + path, { token, body });
  const lote = { categoria: 'terreno', endereco: 'Rua do Lote', cidade: 'Rio', medidasTerreno: JSON.stringify({ largura: 20, profundidade: 30, frontal: 5, fundos: 3, direita: 2, esquerda: 2 }) };
  const im = (await post('terrenos', lote)).body;
  assert.deepEqual([+im.areaTotal, +im.perimetro, +im.areaRecuo], [600,100,248]);
  assert.equal((await post('terrenos', { ...lote, medidasTerreno: null, areaTotal: 80, areaRecuo: 90 })).status, 400);
  const empresa = (await post('empresas', { nome: 'Rede Terrenos' })).body;
  const vinculos = { empresaId: empresa.id, imovelId: im.id };
  const op = await post('oportunidades', { ...vinculos, propostaAluguel: 1200, propostaCdu: 3500, propostaMetodo: 'WhatsApp' });
  assert.deepEqual([+op.body.propostaAluguel, +op.body.propostaCdu, op.body.propostaMetodo], [1200,3500,'WhatsApp']);
  assert.equal((await post('leads', { nome: 'Busca IA', origem: 'ia', telefone: '21999998888' })).body.origem, 'ia');
  const path = 'financeiro/negocios';
  const parceiro = (await post('parceiros', { nome: 'Executivo Financeiro', tipo: 'indicador' })).body;
  const data = '2026-12-15';
  const negocio = { ...vinculos, tipo: 'locacao', parceiroId: parceiro.id, percentual: 30, aliquota: 10, status: 'fechado', fechamento: data,
    receitas: [{ descricao: '1ª parcela', metodo: 'alugueis', fator: 2, base: 1000, data, status: 'recebido' }],
    despesas: [{ categoria: 'planta', pagador: 'rateio', valor: 100, status: 'pago', data }, { categoria: 'impostos', pagador: 'empresa', automatico: true, status: 'pendente', data }] };
  const salvo = await post(path, negocio);
  assert.equal(salvo.status, 200, JSON.stringify(salvo.body));
  const { resultado, custo, comissao } = await import('../src/lib/negocio.mjs');
  assert.deepEqual(resultado(salvo.body), { receita: 200000, despesas: 10000, recebido: 200000, receber: 0, pagar: 20000, impostos: 20000, lucro: 170000, empresa: 110000, executivo: 60000 }); // despesa em rateio não reduz mais o repasse: só impostos
  assert.deepEqual(custo(salvo.body.despesas[0], salvo.body), { empresa: 10000, executivo: 0 });
  assert.deepEqual(custo({ categoria: 'impostos', pagador: 'rateio', valor: 100 }, salvo.body), { empresa: 7000, executivo: 3000 });
  assert.equal(comissao({ metodo: 'percentual', base: 1050, fator: 2.5 }), 2625);
  assert.equal(comissao({ metodo: 'fixo', base: 14.32 }), 1432);
  const put = body => req('PUT', '/api/' + path + '/' + salvo.body.id, { token, body });
  assert.equal((await put({ ...salvo.body, receitas: [], despesas: [] })).status, 400);
  const editado = structuredClone(salvo.body);
  Object.assign(editado.despesas[1], { automatico: false, valor: 125 });
  assert.equal(resultado((await put(editado)).body).lucro, 177500);
  assert.equal((await put(editado)).status, 409);
  assert.equal((await post(path, { ...negocio, percentual: 110 })).status, 400);
});

test('código exato e categoria delimitam todo o ciclo do ativo', async () => {
  const base = { endereco: 'Rua dos Ativos', cidade: 'RJ' };
  const codigo = 'GalP-009 A/ç#1';
  const galpao = { ...base, codigo, categoria: 'terreno_galpao', profundidade: 27.35, areaUtil: 125.5 };
  const criado = await req('POST', '/api/terrenos', { token, body: galpao });
  assert.equal(criado.status, 200, JSON.stringify(criado.body));
  const url = '/terrenos/' + encodeURIComponent(codigo);
  const errado = url.replace('terrenos','imoveis');
  assert.equal((await req('GET', '/api' + url, { token })).body.codigo, codigo);
  for (const path of [errado, errado + '/editar', '/apresentacao'+errado, '/apresentacao'+errado+'/fotos', '/apresentacao'+errado+'/pdf', '/api/public'+errado, '/api'+errado, '/api'+url.toLowerCase(), '/api/terrenos/'+criado.body.id]) {
    assert.equal((await req('GET', path, { token })).status, 404, path);
  }
  assert.equal((await req('DELETE', '/api'+errado, {token})).status, 404);
  assert.equal((await req('PUT', '/api'+url, {token,body:{categoria:'loja'}})).status,400);
  const html = (await req('GET', '/apresentacao'+url)).body;
  assert.match(html, /Profundidade<\/b>/);
  assert.match(html, /27,35 m/);
  assert.match(html, /125,50 m²/);
  assert.equal((await req('GET','/api/imoveis?categoria=terreno_galpao',{token})).body.length,0);
  const n = await req('POST','/api/imoveis',{token,body:{...base,codigo:String(criado.body.id)}});
  assert.equal((await req('GET','/api/imoveis/'+criado.body.id,{token})).body.id,n.body.id);
  assert.equal((await req('PUT','/api'+url,{token,body:{codigo:'GalP-01'}})).status,200);
  assert.equal((await req('GET','/api'+url,{token})).status,404);
});

test('Luiz: divisão do bruto, imposto sobre a empresa e custos por pagador', async () => {
  const { imposto, demonstrativo } = await import('../src/lib/negocio.mjs');
  const n = { percentual: 50, aliquota: 11.2, baseImposto: 'empresa', receitas: [{ metodo:'alugueis', base:25000, fator:1 }], despesas: [] };
  assert.equal(imposto(n),140000);
  assert.equal(imposto({...n,baseImposto:'total'}),280000);
  n.despesas.push({categoria:'impostos', valor:1400, pagador:'rateio'}, {categoria:'planta', valor:600, pagador:'empresa'});
  const r = demonstrativo(n);
  assert.deepEqual(r.empresa, { receita:1250000, despesas:60000, impostos:70000, lucro:1120000 });
  assert.deepEqual(r.executivo, { receita:1250000, despesas:0, impostos:70000, lucro:1180000 });
  assert.equal(r.total.lucro,2300000);
  // repasse ao executivo: deduz só a parte dele nos impostos; despesas nunca reduzem o repasse, mesmo marcadas como rateio/executivo
  for (const pagador of ['executivo','rateio']) { n.despesas[1].pagador=pagador; const d=demonstrativo(n);
    assert.deepEqual(d.executivo, { receita:1250000, despesas:0, impostos:70000, lucro:1180000 });
    assert.deepEqual(d.empresa, { receita:1250000, despesas:60000, impostos:70000, lucro:1120000 }); }
  n.despesas[0].pagador='empresa';
  assert.equal(demonstrativo(n).executivo.lucro,1250000);
  // exemplo do Luiz: aluguel 20.000, imposto 2.000 (saldo 18.000), despesa de 500 por conta da empresa → repasse de 50% = 9.000; empresa fica com 8.500
  const ex = demonstrativo({ percentual: 50, receitas: [{ metodo:'alugueis', base:20000, fator:1 }], despesas: [{categoria:'impostos', valor:2000, pagador:'rateio'}, {categoria:'outros', valor:500, pagador:'rateio'}] });
  assert.deepEqual([ex.executivo.lucro, ex.empresa.lucro, ex.total.lucro], [900000, 850000, 1750000]);
  assert.equal(demonstrativo({...n,percentual:0,despesas:[]}).empresa.lucro,2500000);
});

test('imóvel excluído libera o código: reutilização manual e pela numeração automática', async () => {
  const { prisma } = require('./helpers');
  // código digitado: depois de excluir, o mesmo código serve a um novo cadastro
  const a = await req('POST', '/api/imoveis', { token, body: { codigo: 'PB-REUSO', endereco: 'Rua Antiga', cidade: 'RJ' } });
  assert.equal(a.status, 200);
  await req('POST', `/api/imoveis/PB-REUSO/documentos`, { token, body: { tipo: 'planta', nome: 'Planta', url: 'https://example.com/p' } });
  await req('POST', `/api/imoveis/PB-REUSO/apresentacoes-segmento`, { token, body: { segmento: 'farmacias' } });
  assert.equal((await req('DELETE', '/api/imoveis/PB-REUSO', { token })).status, 200);
  assert.equal(await prisma.imovel.count({ where: { codigo: 'PB-REUSO' } }), 0);
  const b = await req('POST', '/api/imoveis', { token, body: { codigo: 'PB-REUSO', endereco: 'Rua Nova', cidade: 'RJ' } });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const novo = (await req('GET', '/api/imoveis/PB-REUSO', { token })).body;
  // nada do imóvel excluído volta junto com o código
  assert.deepEqual([novo.endereco, novo.documentos.length, novo.apresentacoesSegmento.length], ['Rua Nova', 0, 0]);
  await req('DELETE', '/api/imoveis/PB-REUSO', { token });

  // numeração automática: excluído o último código, o próximo cadastro o recebe de novo
  const x = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua X', cidade: 'RJ' } })).body;
  const y = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Y', cidade: 'RJ' } })).body;
  assert.equal((await req('DELETE', `/api/imoveis/${y.codigo}`, { token })).status, 200);
  const z = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua Z', cidade: 'RJ' } })).body;
  assert.equal(z.codigo, y.codigo);
  // código do meio continua de outro imóvel: a sequência não o entrega de novo
  assert.equal((await req('DELETE', `/api/imoveis/${x.codigo}`, { token })).status, 200);
  const w = (await req('POST', '/api/imoveis', { token, body: { endereco: 'Rua W', cidade: 'RJ' } })).body;
  assert.notEqual(w.codigo, z.codigo);
  // ...mas pode ser digitado
  assert.equal((await req('POST', '/api/imoveis', { token, body: { codigo: x.codigo, endereco: 'Rua X2', cidade: 'RJ' } })).status, 200);
});

test('apresentações por segmento: uma por segmento, código com sufixo, regenerar e excluir sem tocar no imóvel', async () => {
  const { SEGMENTOS } = require('../src/lib/segmentos');
  assert.deepEqual(SEGMENTOS.map((s) => `${s.nome} - ${s.sufixo}`), ['Farmácias - F', 'Pet Shops - PS', 'Cosméticos - C', 'Eventos - E', 'Móveis - M', 'Moda - MO', 'Padarias - PA',
    'Bicicletas Elétricas - BE', 'Produtos Naturais - PN', 'Utilidades Domésticas - UD', 'Semijoias/Relógios - SR', 'Óticas - O']);
  assert.equal(new Set(SEGMENTOS.map((s) => s.sufixo)).size, 12);

  const im = (await req('POST', '/api/imoveis', { token, body: { codigo: 'PB-060', titulo: 'Loja do segmento', endereco: 'Rua Seg', cidade: 'Rio de Janeiro', observacoes: 'Obs' } })).body;
  const rota = '/api/imoveis/PB-060/apresentacoes-segmento';
  const antes = (await req('GET', '/api/imoveis/PB-060', { token })).body;
  const principalAntes = await (await fetch(`${getBase()}/apresentacao/imoveis/PB-060`)).text();

  assert.equal((await req('POST', rota, { body: { segmento: 'farmacias' } })).status, 401);
  assert.equal((await req('POST', rota, { token, body: { segmento: 'inexistente' } })).status, 400);
  const f = await req('POST', rota, { token, body: { segmento: 'farmacias' } });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.deepEqual([f.body.codigo, f.body.nome, f.body.sufixo, f.body.url], ['PB-060-F', 'Farmácias', 'F', '/apresentacao/imoveis/PB-060/segmento/F']);
  // um por segmento: duplicidade é conflito
  const dup = await req('POST', rota, { token, body: { segmento: 'farmacias' } });
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /já tem a apresentação de Farmácias \(PB-060-F\)/);
  assert.equal((await req('POST', rota, { token, body: { segmento: 'pet_shops' } })).body.codigo, 'PB-060-PS');
  assert.equal((await req('POST', rota, { token, body: { segmento: 'cosmeticos' } })).body.codigo, 'PB-060-C');
  let detalhe = (await req('GET', '/api/imoveis/PB-060', { token })).body;
  assert.deepEqual(detalhe.apresentacoesSegmento.map((a) => a.codigo), ['PB-060-F', 'PB-060-PS', 'PB-060-C']);

  // documento público com o código do segmento; a apresentação principal segue com o código do imóvel
  const pagina = await fetch(`${getBase()}/apresentacao/imoveis/PB-060/segmento/F`);
  assert.equal(pagina.status, 200);
  const html = await pagina.text();
  assert.match(html, /<title>PB-060-F - Apresentação comercial<\/title>/);
  assert.match(html, /<strong>PB-060-F<\/strong>/);
  assert.match(html, /href="\/apresentacao\/imoveis\/PB-060\/segmento\/F\/pdf"/);
  assert.match(html, /Loja do segmento/);
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/PB-060/segmento/f`)).status, 200);
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/PB-060/segmento/O`)).status, 404); // segmento não gerado
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/PB-060/segmento/ZZ`)).status, 404);
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/PB-060/segmento/O/pdf`)).status, 404);

  // regenerar mantém o código e o registro; excluir remove só aquela apresentação
  const regen = await req('POST', `${rota}/farmacias/regenerar`, { token });
  assert.equal(regen.status, 200);
  assert.deepEqual([regen.body.codigo, regen.body.id], ['PB-060-F', f.body.id]);
  assert.ok(new Date(regen.body.geradoEm) >= new Date(f.body.geradoEm));
  assert.equal((await req('POST', `${rota}/oticas/regenerar`, { token })).status, 404);
  assert.equal((await req('DELETE', `${rota}/pet_shops`, { token })).status, 200);
  assert.equal((await req('DELETE', `${rota}/pet_shops`, { token })).status, 404);
  assert.equal((await fetch(`${getBase()}/apresentacao/imoveis/PB-060/segmento/PS`)).status, 404);
  detalhe = (await req('GET', '/api/imoveis/PB-060', { token })).body;
  assert.deepEqual(detalhe.apresentacoesSegmento.map((a) => a.codigo), ['PB-060-F', 'PB-060-C']);

  // nenhuma operação mexe no imóvel nem na apresentação principal
  assert.equal(detalhe.atualizadoEm, antes.atualizadoEm);
  assert.equal(detalhe.codigo, 'PB-060');
  assert.equal(await (await fetch(`${getBase()}/apresentacao/imoveis/PB-060`)).text(), principalAntes);
  assert.doesNotMatch(principalAntes.replace(/<style>[\s\S]*?<\/style>/, ''), /PB-060-F|Concorrentes/);
  assert.equal(im.codigo, 'PB-060');
});

test('concorrentes do segmento: filtro por etiqueta, raio de 1 km, sem repetição e seção só na 2ª folha', () => {
  const { listarConcorrentes } = require('../src/services/entorno');
  const { porChave } = require('../src/lib/segmentos');
  const { renderApresentacao } = require('../src/templates/apresentacao');
  const geo = { lat: -22.9, lon: -43.2 };
  const a = (dLat, tags, extra = {}) => ({ type: 'node', lat: geo.lat + dLat, lon: geo.lon, tags, ...extra });
  const elementos = [
    a(0.0045, { amenity: 'pharmacy', name: 'Drogaria Longe' }), // ~500 m
    a(0.001, { amenity: 'pharmacy', name: 'Drogaria Perto' }), // ~110 m
    a(0.00105, { amenity: 'pharmacy', name: 'drogaria perto' }), // mesmo estabelecimento mapeado duas vezes
    { type: 'way', center: { lat: geo.lat + 0.002, lon: geo.lon }, tags: { shop: 'chemist' } }, // sem nome
    a(0.002, { shop: 'pet', name: 'Pet Feliz' }),
    a(0.02, { amenity: 'pharmacy', name: 'Fora do raio' }), // ~2,2 km
    a(0.001, { amenity: 'bank', name: 'Banco' }),
  ];
  const farm = listarConcorrentes(elementos, geo, porChave('farmacias'));
  assert.equal(farm.total, 3);
  assert.deepEqual(farm.itens.map((x) => x.nome), ['Drogaria Perto', null, 'Drogaria Longe']);
  assert.deepEqual(farm.itens.map((x) => x.dist), [110, 220, 500]);
  assert.deepEqual(listarConcorrentes(elementos, geo, porChave('pet_shops')).itens.map((x) => x.nome), ['Pet Feliz']);
  assert.equal(listarConcorrentes(elementos, geo, porChave('oticas')).total, 0);

  const imovel = { codigo: 'PB-060', titulo: 'Loja', endereco: 'Rua A', cidade: 'Rio de Janeiro', uf: 'RJ', tipo: 'locacao', status: 'disponivel', criadoEm: '2026-10-01', fotos: [], documentos: [] };
  const segmento = { nome: 'Farmácias', sufixo: 'F', codigo: 'PB-060-F', concorrentes: { ...farm, itens: [...farm.itens, { nome: '<b>X</b>', dist: 900 }] } };
  const html = renderApresentacao(imovel, 'data:image/png;base64,AAAA', { completa: true, segmento });
  const [primeira, segunda] = html.split('<article class="sheet details"');
  assert.doesNotMatch(primeira.replace(/<style>[\s\S]*?<\/style>/, ''), /Concorrentes/);
  assert.match(segunda, /Concorrentes em 1 km · Farmácias/);
  assert.match(segunda, /<strong>3<\/strong> concorrentes mapeados/);
  assert.match(segunda, /Drogaria Perto<\/strong><em>110 m<\/em>/);
  assert.match(segunda, /Estabelecimento sem nome no mapa/);
  assert.match(segunda, /&lt;b&gt;X&lt;\/b&gt;/);
  // sem concorrentes mapeados, a seção informa isso; sem consulta (null), não aparece
  assert.match(renderApresentacao(imovel, 'data:image/png;base64,AAAA', { completa: true, segmento: { ...segmento, concorrentes: { total: 0, itens: [] } } }), /<strong>0<\/strong> concorrentes mapeados no raio de 1 km do imóvel\./);
  assert.doesNotMatch(renderApresentacao(imovel, 'data:image/png;base64,AAAA', { completa: true, segmento: { ...segmento, concorrentes: null } }).replace(/<style>[\s\S]*?<\/style>/, ''), /Concorrentes/);
  // a apresentação principal nunca traz a seção
  assert.doesNotMatch(renderApresentacao(imovel, 'data:image/png;base64,AAAA', { completa: true }).replace(/<style>[\s\S]*?<\/style>/, ''), /Concorrentes|PB-060-F/);
});
