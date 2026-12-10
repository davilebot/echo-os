import { expect, test } from '@playwright/test';

import { entrar } from './login';

test('publica uma versão do processo e baixa em Markdown', async ({ page }) => {
  await entrar(page, 'davi@demo.echoos');
  await page.goto('/conhecimento');
  await page.getByRole('link', { name: /Processo de kickoff/ }).first().click();
  await page.waitForURL(/paginas\/\d+/);
  await page.getByRole('button', { name: 'Publicar versão' }).click();
  await expect(page.getByText(/versão \d+ publicada/i).first()).toBeVisible();
  await expect(page.getByText('Versões publicadas')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Mais ações da página' }).click();
  await page.getByRole('menuitem', { name: 'Baixar em Markdown' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Processo-de-kickoff.md');
});

test('importa uma skill em .zip e os arquivos dela ficam na página', async ({ page }, info) => {
  const { strToU8, zipSync } = await import('fflate');
  const name = `skill-e2e-${info.project.name}-${Date.now()}`;
  const zip = zipSync({ [`${name}/SKILL.md`]: strToU8(`---\nname: ${name}\ndescription: Teste de importação.\n---\n\nCorpo da skill.\n`), [`${name}/scripts/rodar.py`]: strToU8('print(1)') });
  await entrar(page, 'davi@demo.echoos');
  await page.goto('/conhecimento');
  await page.getByRole('button', { name: 'Importar skill' }).click();
  await expect(page.getByLabel(/Link da skill/)).toBeVisible();
  await page.getByLabel('Arquivo da skill').setInputFiles({ name: 'skill.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await page.waitForURL(/paginas\/\d+/);
  await expect(page.getByText('Arquivos da skill')).toBeVisible();
  await expect(page.getByRole('link', { name: 'scripts/rodar.py' })).toBeVisible();
});
