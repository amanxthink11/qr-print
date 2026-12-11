import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const rules = fileURLToPath(new URL('../../supabase/functions/_shared/jobRules.ts', import.meta.url))
const brand = fileURLToPath(new URL('../../shared/brand.ts', import.meta.url))

export default defineConfig({
  plugins: [react()],
  // One .env at the repo root serves both apps.
  envDir: repoRoot,
  resolve: {
    alias: { '@rules': rules, '@brand': brand },
  },
  server: {
    port: 5173,
    fs: { allow: [repoRoot] },
  },
})
