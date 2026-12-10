import { expect, test } from '@playwright/test';

import { entrar } from './login';

test('gestor revisa o ICP, o cliente aprova e o histórico mostra a mudança', async ({ page }) => {
  await entrar(page, 'luiz@demo.echoos');
  await page.goto('/clientes');
  await page.getByRole('link', { name: /Horizonte Estúdio/ }).first().click();
  await page.waitForURL(/clientes\/\d+/, { timeout: 120_000 });
  await page.getByRole('navigation', { name: 'Seções do cliente' }).getByRole('link', { name: 'ICP' }).click();
  // O mesmo banco serve às duas larguras: parte da versão que estiver vigente.
  const atual = Number((await page.getByText(/^ICP versão \d+$/).first().textContent())!.match(/\d+/)![0]);

  await page.getByRole('button', { name: 'Revisar ICP' }).click();
  await page.getByLabel('Por que o ICP vai mudar?').fill('Cliente pediu para incluir indústria');
  await page.getByRole('button', { name: 'Abrir rascunho' }).click();

  const editor = page.getByRole('dialog', { name: 'Rascunho do ICP' });
  await expect(editor).toBeVisible();
  const segmentoBuscar = editor.locator('input[name="segmento.incluir"]');
  const novo = `Indústria ${test.info().project.name}`;
  await segmentoBuscar.fill(`${await segmentoBuscar.inputValue()}, ${novo}`);
  await editor.getByRole('button', { name: 'Salvar rascunho' }).click();
  // Valor fora das listas: o sistema pergunta antes de cadastrar.
  await expect(editor.getByRole('alert')).toContainText(novo);
  await editor.getByRole('button', { name: 'Cadastrar e salvar' }).click();
  await expect(editor).toBeHidden();

  await page.getByRole('button', { name: 'Registrar aprovação' }).click();
  const aprovar = page.getByRole('dialog', { name: 'Aprovação do cliente' });
  await aprovar.getByLabel('Link da evidência (email, mensagem, ata)').fill('https://exemplo.com/aprovacao');
  await aprovar.getByRole('button', { name: 'Aprovar' }).click();

  await expect(page.getByText(`ICP versão ${atual + 1}`)).toBeVisible();
  await expect(page.getByText('Vigente', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(`+ Segmento · Buscar: ${novo}`).first()).toBeVisible();
});
