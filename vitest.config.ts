import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Same aliases as the apps' vite configs, so tests can import app modules.
export default defineConfig({
  resolve: {
    alias: {
      '@brand': fileURLToPath(new URL('./shared/brand.ts', import.meta.url)),
      '@rules': fileURLToPath(new URL('./supabase/functions/_shared/jobRules.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
