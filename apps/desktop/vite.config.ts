import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const rules = fileURLToPath(new URL('../../supabase/functions/_shared/jobRules.ts', import.meta.url))
const brand = fileURLToPath(new URL('../../shared/brand.ts', import.meta.url))

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  plugins: [react()],
  envDir: repoRoot,
  clearScreen: false,
  resolve: { alias: { '@rules': rules, '@brand': brand } },
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: [repoRoot] },
    watch: { ignored: ['**/src-tauri/**'] },
  },
})
