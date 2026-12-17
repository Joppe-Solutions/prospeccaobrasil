import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { login } from './helpers.js';

test.beforeEach(async ({ page }) => { await login(page); });

test('terrenos em lista própria, cálculo e detalhe', async ({ page }) => {
  await page.goto('/terrenos');
  await page.getByRole('link', { name: 'Novo terreno' }).first().click();
  const d = page.getByRole('dialog');
  const avancar = () => d.getByRole('button', { name: 'Próximo' }).click();
  await d.locator('#wz-titulo').fill('Lote de teste');
  await d.locator('#wz-codigo').fill('Lt-Z009');
  await avancar();
  await d.locator('#wz-endereco').fill('Rua Terreno Teste');
  await d.locator('#wz-cidade').fill('Rio de Janeiro');
  await avancar();
  await expect(d.locator('#wz-areaUtil')).toHaveCount(0);
  await d.locator('#profundidade').fill('30');
  await d.getByLabel(/Calcular pelas medidas/).check();
  await expect(d.locator('#profundidade')).toHaveValue('30,00');
  await d.locator('#largura').fill('20');
  await d.locator('#frontal').fill('4');
  await expect(d.locator('#wz-areaTotal')).toHaveValue('600,00');
  await expect(d.locator('#wz-perimetro')).toHaveValue('100,00');
  await expect(d.locator('#wz-areaRecuo')).toHaveValue('80,00');
  for (let i = 0; i < 4; i++) await avancar();
  await d.getByRole('button', { name: 'Cadastrar terreno' }).click();
  await expect(page).toHaveURL(/terrenos\/Lt-Z009$/);
  await expect(page.locator('main')).toContainText('80 m²');
  await expect(page.getByRole('link', {name:'Apresentação',exact:true})).toHaveAttribute('href','/apresentacao/terrenos/Lt-Z009');
  const resposta = await page.goto('/imoveis/Lt-Z009');
  expect(resposta.status()).toBe(404);
  await expect(page.locator('main')).toContainText('Registro não encontrado');
  await page.goto('/terrenos');
  await expect(page.locator('main')).toContainText('Rua Terreno Teste');
  await page.goto('/imoveis');
  await expect(page.locator('main')).toContainText('PB-E2E');
  await expect(page.locator('main')).not.toContainText('Rua Terreno Teste');
});

test('negócio com comissão, imposto e lucro persistido', async ({ page }) => {
  await page.goto('/financeiro');
  await page.getByRole('button', { name: 'Novo negócio' }).first().click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Cliente', { exact: true }).selectOption({ label: 'Empresa E2E' }, { force: true });
  await d.getByLabel('Imóvel', { exact: true }).selectOption({ value: '1' }, { force: true });
  await d.getByRole('button', { name: /Receita \/ parcela/ }).click();
  await d.getByLabel('Aluguel (R$)').fill('2000');
  await d.getByLabel('Comissão (%)').fill('50');
  await d.getByLabel('Alíquota (%)').fill('10');
  await d.getByRole('button', { name: 'Lançar imposto' }).click();
  await expect(d.locator('.neg-resultado')).toContainText('900,00');
  await d.getByRole('button', { name: 'Salvar' }).click();
  await expect(d).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'NEG-0001' }).click();
  await expect(d.locator('.neg-resultado')).toContainText('900,00');
});

test('exportação de clientes traz contato, cargo e faixa de área', async ({ page }) => {
  await page.goto('/empresas');
  await expect(page.locator('main')).toContainText('Rede Méier E2E');
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('"Contato";"Cargo";"Premissas";"Regiões de Interesse"');
  expect(csv).toContain('80 – 200 m²');
});

test('Terreno/Galpão com profundidade manual, área útil e pré-análise', async ({ page }) => {
  await page.goto('/terrenos/novo/cadastro');
  const d = page.getByRole('dialog');
  const proximo = () => d.getByRole('button', { name: 'Próximo' }).click();
  await d.locator('#wz-codigo').fill('Gal-Z9/22');
  await d.locator('#wz-categoria').selectOption('terreno_galpao');
  await proximo();
  await d.locator('#wz-endereco').fill('Rua dos Galpões');
  await d.locator('#wz-cidade').fill('Rio de Janeiro');
  await proximo();
  await d.locator('#profundidade').fill('46,2');
  await d.locator('#wz-areaUtil').fill('540');
  await expect(d.locator('#profundidade')).toHaveValue('46,20');
  for (let i = 0; i < 4; i++) await proximo();
  await d.getByRole('button', { name: 'Cadastrar terreno' }).click();
  await expect(page).toHaveURL(/terrenos\/Gal-Z9%2F22$/);
  await page.locator('#doc-tipo').selectOption('pre_analise');
  await page.locator('#doc-arquivo').setInputFiles({ name: 'estudo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await page.getByRole('button', { name: 'Adicionar documento' }).click();
  await expect(page.getByRole('link', { name: 'estudo.pdf' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'estudo.pdf' })).toBeVisible();
  await page.goto('/apresentacao/terrenos/Gal-Z9%2F22');
  await expect(page.locator('.ficha')).toContainText('46,20 m');
  await expect(page.locator('.ficha')).toContainText('540,00 m²');
  await expect(page.locator('body')).not.toContainText('estudo.pdf');
});
