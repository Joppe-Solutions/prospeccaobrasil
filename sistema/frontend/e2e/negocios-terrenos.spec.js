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
  await avancar();
  await d.locator('#wz-endereco').fill('Rua Terreno Teste');
  await d.locator('#wz-cidade').fill('Rio de Janeiro');
  await avancar();
  await expect(d.locator('#wz-areaUtil')).toHaveCount(0);
  await d.getByLabel(/Calcular pelas medidas/).check();
  await d.locator('#largura').fill('20');
  await d.locator('#profundidade').fill('30');
  await d.locator('#frontal').fill('4');
  await expect(d.locator('#wz-areaTotal')).toHaveValue('600');
  await expect(d.locator('#wz-perimetro')).toHaveValue('100');
  await expect(d.locator('#wz-areaRecuo')).toHaveValue('80');
  for (let i = 0; i < 4; i++) await avancar();
  await d.getByRole('button', { name: 'Cadastrar terreno' }).click();
  await expect(page).toHaveURL(/terrenos\/\d+$/);
  await expect(page.locator('main')).toContainText('80 m²');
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
