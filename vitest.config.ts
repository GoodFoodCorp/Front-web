import { configDefaults, defineConfig } from 'vitest/config';

// Les tests unitaires sont dans src/. Les specs Playwright de e2e-tests/ ont leur
// propre lanceur (npm test dans e2e-tests) et ne doivent pas être ramassées ici.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, 'e2e-tests/**', 'contracts/**'] },
});
