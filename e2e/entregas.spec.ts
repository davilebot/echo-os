import { expect, test } from '@playwright/test';

import { entrar } from './login';

test('gestor registra uma parcial, o saldo cai e a conferência fica registrada', async ({ page }) => {
  await entrar(page, 'luiz@demo.echoos');
  await page.goto('/clientes');
  await page.getByRole('link', { name: /Aurora Comercial/ }).first().click();
  await page.waitForURL(/clientes\/\d+/);
  await page.getByRole('navigation', { name: 'Seções do cliente' }).getByRole('link', { name: /Entregas/ }).click();
  await page.getByRole('link', { name: /Entregar a lista do ciclo/ }).first().click();

  const panel = page.getByRole('dialog', { name: /Entregar a lista do ciclo/ });
  const saldo = panel.getByText(/de 100 empresas no ciclo/);
  await expect(saldo).toBeVisible();
  const antes = Number((await saldo.textContent())!.match(/(\d+) de 100/)![1]);

  await panel.getByRole('button', { name: 'Registrar parcial' }).click();
  await panel.getByLabel('Quantidade de empresas').fill('10');
  await panel.getByLabel('Link do arquivo').fill('https://drive.exemplo/parcial.xlsx');
  await panel.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(panel.getByText(`${antes + 10} de 100 empresas no ciclo`)).toBeVisible();

  // Concluir com saldo aberto é recusado e diz quanto falta.
  const unchecked = panel.getByRole('checkbox', { checked: false });
  for (let left = await unchecked.count(); left > 0; left--) {
    await unchecked.first().click();
    await expect(unchecked).toHaveCount(left - 1);
  }
  await panel.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.getByText(`Faltam ${100 - antes - 10} empresas`)).toBeVisible();

  await panel.getByRole('button', { name: 'Conferir' }).last().click();
  await panel.getByLabel('Aprovadas').fill('9');
  await panel.getByLabel('Rejeitadas').fill('1');
  await panel.getByRole('button', { name: 'Salvar conferência' }).click();
  await expect(panel.getByText('9 aprovadas, 1 rejeitada')).toBeVisible();
});
