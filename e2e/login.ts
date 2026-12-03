import type { Page } from '@playwright/test';

export const SENHA = 'echoos-demo-2026';

export async function entrar(page: Page, email: string) {
  await page.goto('/entrar');
  await page.getByLabel(/e-?mail/i).fill(email);
  await page.getByLabel(/senha/i).fill(SENHA);
  await page.getByRole('button', { name: /entrar/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/entrar'));
}
