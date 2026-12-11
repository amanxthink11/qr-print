import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Same aliases as the apps' vite configs, so tests can import app modules.
export default defineConfig({
  // NEVER load the repo's .env in tests: it points at the production backend.
  // tests/ has no .env, so VITE_SUPABASE_* stay undefined and the app clients
  // are created with an unreachable placeholder URL.
  envDir: fileURLToPath(new URL('./tests', import.meta.url)),
  resolve: {
    alias: {
      '@brand': fileURLToPath(new URL('./shared/brand.ts', import.meta.url)),
      '@rules': fileURLToPath(new URL('./supabase/functions/_shared/jobRules.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
})
