import { defineConfig, devices } from '@playwright/test';

// Une seule origine: le front (nginx) proxifie /api vers tous les services.
// Par défaut la pile jetable de docker-compose.e2e.yml (port 3300). Pour viser un
// autre environnement: E2E_BASE_URL=https://... (comptes de démo requis, voir README).
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3300';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Les parcours partagent la base (stock, restaurant): un seul worker.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'fr-FR',
  },
  projects: [
    { name: 'api', testMatch: /.*\.api\.spec\.ts/ },
    { name: 'ui', testMatch: /.*\.ui\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
  ],
});
