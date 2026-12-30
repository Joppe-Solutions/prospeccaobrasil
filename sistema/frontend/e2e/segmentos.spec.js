import { test, expect } from '@playwright/test';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { login, watchErrors, expectNoErrors } from './helpers.js';

test.beforeEach(async ({ page }) => { await login(page); });

test('apresentações por segmento: gerar, impedir duplicidade, abrir, regenerar e excluir', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/imoveis/PB-E2E');
  const painel = page.locator('.panel', { has: page.getByRole('heading', { name: 'Apresentações por segmento' }) });
  await expect(painel).toContainText('Nenhuma apresentação por segmento gerada');

  // lista suspensa com os 12 segmentos e o código que cada um recebe
  await painel.getByRole('button', { name: 'Nova apresentação' }).click();
  const segmento = painel.getByLabel('Segmento');
  await expect(segmento.locator('option')).toHaveCount(13);
  await expect(segmento.locator('option').nth(1)).toHaveText('Farmácias · PB-E2E-F');
  await expect(segmento.locator('option').nth(12)).toHaveText('Óticas · PB-E2E-O');
  await segmento.selectOption('pet_shops');
  await painel.getByRole('button', { name: 'Gerar apresentação' }).click();
  const linha = painel.getByRole('row', { name: /PB-E2E-PS/ });
  await expect(linha).toContainText('Pet Shops');

  // um por segmento: o já gerado fica indisponível na lista
  await painel.getByRole('button', { name: 'Nova apresentação' }).click();
  await expect(segmento.locator('option[value="pet_shops"]')).toBeDisabled();
  await expect(segmento.locator('option[value="pet_shops"]')).toContainText('já gerada');
  await segmento.selectOption('farmacias');
  await painel.getByRole('button', { name: 'Gerar apresentação' }).click();
  await expect(painel.getByRole('row', { name: /PB-E2E-F\b/ })).toContainText('Farmácias');
  await expect(painel.locator('tbody tr')).toHaveCount(2);

  // documento público com o código do segmento; a principal segue com o código do imóvel
  const publico = await page.request.get('/apresentacao/imoveis/PB-E2E/segmento/PS');
  expect(publico.status()).toBe(200);
  expect(await publico.text()).toContain('<strong>PB-E2E-PS</strong>');
  expect(await (await page.request.get('/apresentacao/imoveis/PB-E2E')).text()).not.toContain('PB-E2E-PS');
  await expect(linha.getByRole('link', { name: 'Abrir' })).toHaveAttribute('href', '/apresentacao/imoveis/PB-E2E/segmento/PS');
  await expect(linha.getByRole('link', { name: 'PDF' })).toHaveAttribute('href', '/apresentacao/imoveis/PB-E2E/segmento/PS/pdf');

  // regenerar mantém o código; excluir remove só aquela apresentação
  await linha.getByRole('button', { name: 'Regenerar' }).click();
  await expect(page.locator('.wt-snackbar, .snackbar, [role="status"]').first()).toContainText('PB-E2E-PS');
  await expect(linha).toBeVisible();
  await linha.getByRole('button', { name: 'Excluir apresentação PB-E2E-PS' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(painel.getByRole('row', { name: /PB-E2E-PS/ })).toHaveCount(0);
  await expect(painel.locator('tbody tr')).toHaveCount(1);
  expect((await page.request.get('/apresentacao/imoveis/PB-E2E/segmento/PS')).status()).toBe(404);
  await expect(page.locator('#main-content')).toContainText(/PB-E2E/);
  await expectNoErrors(errors);
});

test('proprietários e operadores: PDF com o nome padronizado; planilha com Papel, contato e Cidade, UF', async ({ page }) => {
  const token = await page.evaluate(() => localStorage.getItem('pb_token'));
  const criar = data => page.request.post('/api/proprietarios', { headers: { Authorization: `Bearer ${token}` }, data });
  expect((await criar({ nome: 'Operador PDF E2E', papel: 'operador', marca: 'Marca X', tipoPessoa: 'pf', documento: '111.444.777-35', email: 'operador@exemplo.com', telefone: '(21) 99999-0000', cidade: 'Rio de Janeiro', uf: 'RJ' })).status()).toBe(200);
  expect((await criar({ nome: 'Dono Sem Contato E2E', papel: 'proprietario', cidade: 'Niterói' })).status()).toBe(200);
  await page.goto('/proprietarios');
  await expect(page.getByRole('columnheader', { name: 'Papel' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Operador PDF E2E/ })).toContainText('Rio de Janeiro, RJ');
  const baixar = async formato => {
    await page.getByRole('button', { name: 'Exportar', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: formato, exact: true }).click();
    return download;
  };
  const csvArquivo = await baixar('CSV');
  expect(csvArquivo.suggestedFilename()).toBe('proprietarios_e_operadores.csv');
  const csv = await readFile(await csvArquivo.path(), 'utf8');
  expect(csv).toContain('"Nome";"Papel";"CPF/CNPJ";"Contato";"Cidade"');
  expect(csv).toContain('"Operador PDF E2E";"Operador do ponto";"111.444.777-35";"E-mail: operador@exemplo.com | Telefone: (21) 99999-0000";"Rio de Janeiro, RJ"');
  expect(csv).toContain('"Dono Sem Contato E2E";"Proprietário";"";"E-mail: — | Telefone: —";"Niterói"');
  const pdf = await baixar('PDF');
  expect(pdf.suggestedFilename()).toBe('proprietarios_e_operadores.pdf');
  const bytes = await readFile(await pdf.path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  await mkdir(path.resolve('../../tmp/pdfs'), { recursive: true });
  await copyFile(await pdf.path(), path.resolve('../../tmp/pdfs/proprietarios_e_operadores.pdf'));
  // clientes: mesmo caminho de exportação, guardado para conferência visual do espaçamento
  await page.goto('/empresas');
  await expect(page.locator('main')).toContainText('E2E');
  const clientes = await baixar('PDF');
  expect(clientes.suggestedFilename()).toBe('empresas.pdf');
  await copyFile(await clientes.path(), path.resolve('../../tmp/pdfs/clientes.pdf'));
});
