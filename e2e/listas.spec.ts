import { expect, test } from '@playwright/test';

import { entrar } from './login';

test('gestor troca o porte na ficha e cadastra uma pessoa com cargo por apelido', async ({ page }) => {
  await entrar(page, 'luiz@demo.echoos');
  await page.goto('/clientes');
  await page.getByRole('link', { name: /Horizonte Estúdio/ }).first().click();
  await page.waitForURL(/clientes\/\d+/, { timeout: 120_000 });

  const saved = page.waitForResponse((r) => r.request().method() === 'POST');
  await page.getByLabel('Trocar porte').selectOption({ label: '201 a 1000' });
  await saved;
  await page.reload();
  await expect(page.getByLabel('Trocar porte').locator('option:checked')).toHaveText('201 a 1000');

  const nome = `Pessoa ${test.info().project.name}`;
  await page.getByRole('button', { name: 'Adicionar pessoa' }).click();
  const sheet = page.getByRole('dialog', { name: 'Nova pessoa' });
  await sheet.getByLabel('Nome').fill(nome);
  await sheet.getByLabel('Cargo').fill('dir. comercial');
  await sheet.getByRole('button', { name: 'Salvar' }).click();
  await expect(sheet).toBeHidden();
  // O apelido liga ao cargo da lista: a ficha mostra o nome oficial.
  await expect(page.getByRole('button', { name: new RegExp(`${nome}.*Diretor comercial`) })).toBeVisible();
});
