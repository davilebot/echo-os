import { expect, test } from '@playwright/test';

import { entrar } from './login';

test('publica uma versão do processo e baixa em Markdown', async ({ page }) => {
  await entrar(page, 'davi@demo.echoos');
  await page.goto('/conhecimento');
  await page.getByRole('link', { name: /Processo de kickoff/ }).first().click();
  await page.waitForURL(/paginas\/\d+/);
  await page.getByRole('button', { name: 'Publicar versão' }).click();
  await expect(page.getByText(/versão \d+ publicada/).first()).toBeVisible();
  await expect(page.getByText('Versões publicadas')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Baixar .md' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Processo-de-kickoff.md');
});
