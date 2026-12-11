// Rebrand compatibility guard (PHASE-0-AUDIT §6). These tests fail if a change
// would break existing shops, printed QR posters, customers' links or saved
// settings while renaming QR Print to PrintMonk.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { brand, stable } from '../shared/brand.ts'
import { parseRoute } from '../apps/web/src/lib/routes.ts'
import { jobLink } from '../apps/web/src/lib/storage.ts'
import { dicts } from '../apps/web/src/lib/i18n.ts'
import { site } from '../apps/web/src/site.ts'
import { buildPosterPdf, posterCopy } from '../apps/desktop/src/lib/poster.ts'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const tauri = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'))
const capabilities = JSON.parse(read('apps/desktop/src-tauri/capabilities/default.json'))

describe('brand', () => {
  it('is PrintMonk with the agreed tagline and palette', () => {
    expect(brand.name).toBe('PrintMonk')
    expect(brand.tagline).toBe('Scan. Upload. Print.')
    expect(brand.colors).toMatchObject({
      primary: '#2563EB',
      dark: '#0F172A',
      background: '#F8FAFC',
      success: '#10B981',
    })
  })

  it('is used by the installer display names', () => {
    expect(tauri.productName).toBe('PrintMonk Desk')
    expect(tauri.app.windows[0].title).toBe('PrintMonk Desk')
    expect(tauri.bundle.publisher).toBe('PrintMonk contributors')
  })
})

describe('values that must never change', () => {
  it('keeps the Tauri identifier (owns sessions and settings)', () => {
    expect(stable.appIdentifier).toBe('org.qrprint.desk')
    expect(tauri.identifier).toBe(stable.appIdentifier)
  })

  it('keeps every saved-settings key from QR Print', () => {
    expect(stable.storageKeys).toEqual({
      customerName: 'qrprint.name',
      recentJobs: 'qrprint.recentJobs',
      language: 'qrprint.lang',
      deskSettings: 'qrprint.desk.settings',
    })
  })

  it('keeps the portal origin printed on posters, and the opener allow-list for it', () => {
    expect(stable.portalOrigin).toBe('https://qr-print-omega.vercel.app')
    const urls = capabilities.permissions
      .filter((p: unknown) => typeof p === 'object')
      .flatMap((p: { allow?: { url: string }[] }) => p.allow ?? [])
      .map((a: { url: string }) => a.url)
    expect(urls).toContain('https://qr-print-omega.vercel.app/*')
    expect(urls).toContain('https://github.com/amanxthink11/qr-print/*')
  })

  it('keeps the legacy download link on the website', () => {
    expect(site.download).toBe('https://github.com/amanxthink11/qr-print/releases/latest/download/QR-Print-Desk-setup.exe')
    expect(stable.legacyDownloadAssetName).toBe('QR-Print-Desk-setup.exe')
  })

  it('migrates old installs instead of installing side by side', () => {
    expect(tauri.bundle.windows.nsis.installerHooks).toBe('./windows/hooks.nsh')
    const hooks = read('apps/desktop/src-tauri/windows/hooks.nsh')
    expect(hooks).toContain('"Software\\QR Print contributors\\QR Print Desk"')
    expect(hooks).toContain('Uninstall\\QR Print Desk"')
    // The old uninstaller must run silently and must never wipe the shared app data folder.
    const execLines = hooks.split('\n').filter(l => l.trim().startsWith('ExecWait'))
    expect(execLines).toHaveLength(1)
    expect(execLines[0]).toContain('/S _?=')
    expect(execLines[0]).not.toContain('DELETEAPPDATA')
  })
})

describe('portal routes (printed on posters and shared with customers)', () => {
  const jobId = '16871844-b569-4cc5-8979-2e8c7ea5453e'
  const token = 'Abc_def-123xyzAbc_def-123xyzAbc_def-123xy'

  it('parses /s/:shopId', () => {
    expect(parseRoute('/s/aman-singh', '')).toEqual({ page: 'shop', shopId: 'aman-singh' })
    expect(parseRoute('/s/aman-singh/', '')).toEqual({ page: 'shop', shopId: 'aman-singh' })
  })

  it('parses /j/:jobId with the token from the fragment', () => {
    expect(parseRoute(`/j/${jobId}`, `#${token}`)).toEqual({ page: 'job', jobId, token })
    expect(parseRoute(`/j/${jobId.toUpperCase()}`, `#${token}`)).toMatchObject({ page: 'job', token })
    expect(parseRoute(`/j/${jobId}`, '#a%2Bb')).toMatchObject({ token: 'a+b' })
    expect(parseRoute(`/j/${jobId}`, '')).toMatchObject({ token: '' })
  })

  it('does not crash on a malformed fragment', () => {
    expect(() => parseRoute(`/j/${jobId}`, '#%E0%A4%A')).not.toThrow()
  })

  it('round-trips job links built by the portal', () => {
    const link = jobLink(jobId, token)
    expect(link).toBe(`/j/${jobId}#${token}`)
    const [path, hash] = link.split('#')
    expect(parseRoute(path, `#${hash}`)).toEqual({ page: 'job', jobId, token })
  })

  it('keeps legal pages; invalid customer links are not treated as shops or jobs', () => {
    expect(parseRoute('/privacy', '')).toEqual({ page: 'legal', doc: 'privacy' })
    expect(parseRoute('/', '')).toEqual({ page: 'home' })
    // Phase 2: unknown paths show a not-found page instead of the home page.
    expect(parseRoute('/s/ab', '')).toEqual({ page: 'not-found' })
    expect(parseRoute('/j/not-a-uuid', '#x')).toEqual({ page: 'not-found' })
  })
})

describe('translations', () => {
  it('has the same keys in English and Hindi, with brand strings', () => {
    expect(Object.keys(dicts.hi).sort()).toEqual(Object.keys(dicts.en).sort())
    expect(dicts.en.appName).toBe('PrintMonk')
    expect(dicts.hi.appName).toBe('PrintMonk')
    expect(dicts.en.tagline).toBe('Scan. Upload. Print.')
    expect(dicts.hi.tagline).toBe(brand.taglineHi)
    for (const lang of [dicts.en, dicts.hi]) {
      for (const v of Object.values(lang)) expect(v).not.toContain('QR Print')
    }
  })
})

describe('QR poster', () => {
  const url = 'https://qr-print-omega.vercel.app/s/aman-singh'

  it('keeps the shop URL unchanged and adds the brand footer', () => {
    const copy = posterCopy('Aman Singh', url)
    expect(copy.url).toBe(url)
    expect(copy.footer).toContain('PrintMonk')
    expect(copy.footer).toContain('Scan. Upload. Print.')
  })

  it('builds a one-page A4 PDF', async () => {
    const bytes = await buildPosterPdf('Aman Singh', url)
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    expect(Math.round(doc.getPage(0).getWidth())).toBe(595)
    expect(doc.getTitle()).toBe('PrintMonk poster')
  })
})
