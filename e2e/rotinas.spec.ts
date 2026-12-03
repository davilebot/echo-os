import { expect, test } from '@playwright/test';

import { entrar } from './login';

test('diretoria vê o passo em paralelo e troca a cadência do ciclo de Leads', async ({ page }) => {
  await entrar(page, 'davi@demo.echoos');
  await page.goto('/ajustes');
  await page.getByRole('link', { name: /Treinamento e Acompanhamento/ }).first().click();
  await page.waitForURL(/ajustes\/servicos\/\d+/);
  await expect(page.getByText('em paralelo').first()).toBeVisible();

  await page.goto('/ajustes');
  await page.getByRole('link', { name: /Geração de Leads/ }).first().click();
  await page.waitForURL(/ajustes\/servicos\/\d+/);
  await page.getByRole('group', { name: 'Vista da rotina' }).first().getByRole('button', { name: 'Lista' }).click();
  await page.getByText(/^Repetir: volta ao/).first().click();
  await page.getByRole('combobox').filter({ has: page.getByRole('option', { name: 'Todo mês, no mesmo dia' }) }).first().selectOption('mesmo_dia');
  await expect(page.getByText(/todo mês, no mesmo dia/).first()).toBeVisible();
});
