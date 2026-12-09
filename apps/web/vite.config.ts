import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const rules = fileURLToPath(new URL('../../supabase/functions/_shared/jobRules.ts', import.meta.url))

export default defineConfig({
  plugins: [react()],
  // One .env at the repo root serves both apps.
  envDir: repoRoot,
  resolve: {
    alias: { '@rules': rules },
  },
  server: {
    port: 5173,
    fs: { allow: [repoRoot] },
  },
})
