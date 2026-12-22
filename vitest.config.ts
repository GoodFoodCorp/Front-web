import { configDefaults, defineConfig } from 'vitest/config';

// Les tests unitaires sont dans src/. Les specs Playwright de e2e-tests/ ont leur
// propre lanceur (npm test dans e2e-tests) et ne doivent pas être ramassées ici.
export default defineConfig({
  test: {
    environment: 'jsdom',
    testTimeout: 15000,
    setupFiles: ['src/test/setup.ts'],
    exclude: [...configDefaults.exclude, 'e2e-tests/**', 'contracts/**'],
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      // Fichiers sans logique : point d'entrée, déclarations de types, ressources
      // de test. Voir aussi sonar.coverage.exclusions dans les workflows.
      exclude: ['src/main.tsx', 'src/**/*.d.ts', 'src/**/*.types.ts', 'src/test/**', 'src/**/*.test.{ts,tsx}', 'src/**/index.ts'],
    },
  },
});
