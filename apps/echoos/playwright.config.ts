import { defineConfig, devices } from '@playwright/test';

/*
 * Roteiros de navegador contra a base fictícia. `e2e/global-setup.ts` recria o
 * banco E2E_DATABASE_URL (migrações + seed de demonstração) e sobe o app nele.
 * CHROME_PATH usa um Chrome já instalado no lugar do baixado pelo Playwright.
 */
const port = 3311;
const executablePath = process.env.CHROME_PATH || undefined;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure', launchOptions: { executablePath } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npx next build && npx next start -p ${port}`,
    port,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { DATABASE_URL: process.env.E2E_DATABASE_URL ?? '', AUTH_SECRET: 'e2e-segredo-e2e-segredo-e2e-segredo' },
  },
});
