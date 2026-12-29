import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Les tests de bout en bout (e2e/) sont lancés par Playwright, pas par Vitest.
// Les composants sont rendus en HTML statique (react-dom/server) : pas de navigateur simulé.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
