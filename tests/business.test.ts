// Phase 5 business rules: deterministic calculations, poster, reports,
// usage indicators and feature flags. Pure functions only (no network).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  estimateCharge,
  parsePageRanges,
  parseRupees,
  PLAN_LIMITS,
  pricingFromShop,
  PRO_PRICE_PAISE,
  resolvePageRanges,
  rupeesInput,
  sheetsFor,
  type PaperSize,
  type PricingConfig,
} from '../supabase/functions/_shared/jobRules.ts'
import { FEATURES, isEnabled, PROPOSED_BUSINESS_PLAN } from '../shared/features.ts'
import { buildPosterPdf, DEFAULT_POSTER, normalizePoster, posterCopy, priceLines } from '../apps/desktop/src/lib/poster.ts'
import { addDays, fillDays, istDate, reportNotes, sumStats, usageView } from '../apps/desktop/src/lib/reports.ts'
import { loadSettings, printerWarning } from '../apps/desktop/src/lib/settings.ts'
import { buildTestPdf } from '../apps/desktop/src/lib/testPage.ts'
import { pagesToShow } from '../apps/desktop/src/components/PreviewModal.tsx'
import type { DailyStats } from '../apps/desktop/src/lib/supabase.ts'

const root = join(__dirname, '..')

describe('page ranges', () => {
  it('parses syntax before the page count is known', () => {
    expect(parsePageRanges(undefined)).toEqual({ ok: true, value: null })
    expect(parsePageRanges('  ')).toEqual({ ok: true, value: null })
    expect(parsePageRanges('All')).toEqual({ ok: true, value: null })
    expect(parsePageRanges(' 1-3 , 5, 8- ')).toEqual({ ok: true, value: '1-3,5,8-' })
    for (const bad of ['0', '3-1', 'a', '1;2', '-2', '1--2', '1-3-5', 5 as unknown as string, '1,'.repeat(60)]) {
      expect(parsePageRanges(bad).ok, String(bad)).toBe(false)
    }
  })

  it('resolves against the real page count, merging overlaps', () => {
    expect(resolvePageRanges('5,1-3,2-4', 10)).toEqual({ ok: true, value: { ranges: '1-5', count: 5 } })
    expect(resolvePageRanges('8-', 10)).toEqual({ ok: true, value: { ranges: '8-10', count: 3 } })
    expect(resolvePageRanges('1,3,5', 5)).toEqual({ ok: true, value: { ranges: '1,3,5', count: 3 } })
    // Selecting every page is stored as "all" (null).
    expect(resolvePageRanges('1-4,5', 5)).toEqual({ ok: true, value: { ranges: null, count: 5 } })
    expect(resolvePageRanges(null, 7)).toEqual({ ok: true, value: { ranges: null, count: 7 } })
  })

  it('rejects pages that do not exist with a clear message', () => {
    const r = resolvePageRanges('2-12', 10)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toBe('The document has 10 pages; page 12 does not exist')
    expect(resolvePageRanges('1', 0).ok).toBe(false)
  })

  it('the preview shows exactly the selected pages (capped at 12)', () => {
    expect(pagesToShow('1-3,7', 10)).toEqual([1, 2, 3, 7])
    expect(pagesToShow(null, 3)).toEqual([1, 2, 3])
    expect(pagesToShow(null, 50)).toHaveLength(12)
  })
})

describe('charges (integer paise, deterministic)', () => {
  const shop: PricingConfig = { bw: 200, color: 1000, bwDuplex: 150, colorDuplex: null, letterExtra: 50, legalExtra: 100 }

  it.each([
    // pages, copies, color, duplex, paper, expected total, sides, sheets
    [1, 1, false, false, 'A4', 200, 1, 1],
    [10, 1, false, false, 'A4', 2000, 10, 10],
    [10, 2, false, false, 'A4', 4000, 20, 20],
    [10, 2, false, true, 'A4', 3000, 20, 10], // duplex B&W rate 1.50 per side
    [9, 2, false, true, 'A4', 2700, 18, 10], // odd pages: last sheet one-sided
    [3, 1, true, false, 'A4', 3000, 3, 3],
    [3, 1, true, true, 'A4', 3000, 3, 2], // no colour duplex rate: same per side
    [4, 1, false, false, 'Legal', 1200, 4, 4], // 4 x 2.00 + 4 sheets x 1.00
    [4, 3, false, true, 'Letter', 2100, 12, 6], // 12 x 1.50 + 6 x 0.50
    [300, 50, true, true, 'Legal', 15000000 + 150 * 50 * 100, 15000, 7500],
  ] as const)('%i pages x%i colour=%s duplex=%s %s = %i paise', (pages, copies, color, duplex, paper, total, sides, sheets) => {
    const r = estimateCharge({ pages, copies, color, duplex, paper: paper as PaperSize }, shop)
    expect(r).toMatchObject({ total, sides, sheets })
    expect(Number.isInteger(r!.total)).toBe(true)
  })

  it('page ranges change only the page count that is charged', () => {
    const sel = resolvePageRanges('1-3,5', 20)
    if (!sel.ok) throw new Error()
    expect(estimateCharge({ pages: sel.value.count, copies: 2, color: false, duplex: false, paper: 'A4' }, shop)?.total).toBe(4 * 2 * 200)
  })

  it('no price set means no estimate (never a guessed zero)', () => {
    expect(estimateCharge({ pages: 2, copies: 1, color: true, duplex: false, paper: 'A4' }, { bw: 200, color: null })).toBeNull()
    expect(estimateCharge({ pages: 0, copies: 1, color: false, duplex: false, paper: 'A4' }, shop)).toBeNull()
    expect(estimateCharge({ pages: 1.5, copies: 1, color: false, duplex: false, paper: 'A4' }, shop)).toBeNull()
  })

  it('matches the reference formula for every combination (exhaustive sweep)', () => {
    const papers: PaperSize[] = ['A4', 'Letter', 'Legal']
    for (const pages of [1, 2, 3, 7, 50, 299])
      for (const copies of [1, 2, 5, 50])
        for (const color of [false, true])
          for (const duplex of [false, true])
            for (const paper of papers) {
              const rate = color ? (duplex ? 1000 : 1000) : duplex ? 150 : 200
              const extra = paper === 'Letter' ? 50 : paper === 'Legal' ? 100 : 0
              const sheets = (duplex ? Math.ceil(pages / 2) : pages) * copies
              const r = estimateCharge({ pages, copies, color, duplex, paper }, shop)!
              expect(r.sheets).toBe(sheets)
              expect(r.sheets).toBe(sheetsFor(pages, { copies, duplex }))
              expect(r.total).toBe(pages * copies * rate + sheets * extra)
            }
  })

  it('maps the shop row to a pricing config', () => {
    expect(
      pricingFromShop({ price_bw_paise: 200, price_color_paise: null, price_bw_duplex_paise: 150 }),
    ).toEqual({ bw: 200, color: null, bwDuplex: 150, colorDuplex: null, letterExtra: null, legalExtra: null })
  })
})

describe('rupee input parsing', () => {
  it.each([
    ['2', 200],
    ['1.5', 150],
    ['1.50', 150],
    ['₹ 10.25', 1025],
    ['Rs. 3', 300],
    ['0', 0],
    ['', null],
  ])('%s -> %s paise', (text, paise) => {
    expect(parseRupees(text)).toEqual({ ok: true, value: paise })
  })

  it.each(['1.234', '-2', 'abc', '1e3', '2.', '1001'])('rejects %s', text => {
    expect(parseRupees(text).ok).toBe(false)
  })

  it('round-trips through the input text', () => {
    for (const p of [0, 5, 150, 200, 1025, 99999]) expect(parseRupees(rupeesInput(p))).toEqual({ ok: true, value: p })
    expect(rupeesInput(null)).toBe('')
  })
})

describe('reports keep estimates and payments apart', () => {
  const row = (day: string, est: number, conf: number, extra: Partial<DailyStats> = {}): DailyStats => ({
    shop_id: 's',
    day,
    jobs_received: 3,
    jobs_printed: 2,
    jobs_rejected: 1,
    sides_printed: 10,
    sheets_printed: 6,
    estimated_paise: est,
    printed_without_price: 0,
    paid_jobs: conf ? 1 : 0,
    confirmed_paise: conf,
    unverified_jobs: 0,
    outstanding_paise: est - conf,
    ...extra,
  })

  it('sums each figure separately', () => {
    const t = sumStats([row('2027-01-01', 1000, 400), row('2027-01-02', 500, 0, { unverified_jobs: 2, printed_without_price: 1 })])
    expect(t).toMatchObject({ jobs_printed: 4, sides_printed: 20, sheets_printed: 12, estimated_paise: 1500, confirmed_paise: 400 })
    expect(reportNotes(t)).toEqual([
      '1 printed job has no estimate (no price was set when it arrived).',
      '2 customers say they have paid: check your UPI app, then mark the job paid.',
    ])
  })

  it('uses India dates and fills empty days', () => {
    expect(istDate(new Date('2027-01-01T18:29:00Z'))).toBe('2027-01-01')
    expect(istDate(new Date('2027-01-01T18:31:00Z'))).toBe('2027-01-02')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    const filled = fillDays([row('2027-01-02', 100, 0)], '2027-01-01', '2027-01-03')
    expect(filled.map(r => [r.day, r.estimated_paise])).toEqual([['2027-01-01', 0], ['2027-01-02', 100], ['2027-01-03', 0]])
  })
})

describe('usage and subscription indicators', () => {
  const now = new Date('2027-01-20T06:00:00Z')
  it('free plan: warns at 80% and blocks at 100%', () => {
    expect(usageView({ jobs_this_month: 50, monthly_limit: 100, plan: 'free', plan_expires_at: null }, now)).toMatchObject({ level: 'ok', left: 50, pct: 50 })
    expect(usageView({ jobs_this_month: 80, monthly_limit: 100, plan: 'free', plan_expires_at: null }, now).level).toBe('warn')
    expect(usageView({ jobs_this_month: 104, monthly_limit: 100, plan: 'free', plan_expires_at: null }, now)).toMatchObject({ level: 'full', left: 0, pct: 100 })
  })
  it('knows when the month resets (India time) and when Pro runs out', () => {
    const u = usageView({ jobs_this_month: 1, monthly_limit: 10000, plan: 'pro', plan_expires_at: '2027-01-23T06:00:00Z' }, now)
    expect(u.resetsOn).toBe('2027-02-01')
    expect(u.daysToReset).toBe(12)
    expect(u.expiryDays).toBe(3)
    expect(usageView({ jobs_this_month: 1, monthly_limit: 100, plan: 'free', plan_expires_at: null }, new Date('2027-12-31T19:00:00Z')).resetsOn).toBe('2028-02-01')
  })
})

describe('QR poster customisation', () => {
  const url = 'https://qr-print-omega.vercel.app/s/aman-singh'
  it('cleans untrusted options and never changes the shop URL', () => {
    const o = normalizePoster({ headline: 'Print here ✓ now', accent: 'red', paper: 'A3' as 'A4', logoDataUrl: 'javascript:alert(1)' })
    expect(o).toMatchObject({ headline: 'Print here  now', accent: DEFAULT_POSTER.accent, paper: 'A4', logoDataUrl: null })
    expect(posterCopy('Shop', url, o).url).toBe(url)
  })
  it('lists only the prices the shop set', () => {
    expect(priceLines({ bw: 200, color: null, bwDuplex: 150 })).toEqual(['B&W Rs 2 per page', 'Two-sided B&W Rs 1.50 per side'])
    expect(priceLines(undefined)).toEqual([])
  })
  it('A4 poster is one portrait page; A5 is two cards on one landscape A4 sheet', async () => {
    const a4 = await PDFDocument.load(await buildPosterPdf('Aman Singh', url, { paper: 'A4' }, { pricing: { bw: 200, color: 1000 }, upiEnabled: true }))
    expect(Math.round(a4.getPage(0).getWidth())).toBe(595)
    const a5 = await PDFDocument.load(await buildPosterPdf('Aman Singh', url, { paper: 'A5' }))
    expect(a5.getPageCount()).toBe(1)
    expect(Math.round(a5.getPage(0).getWidth())).toBe(842)
  })
  it('embeds a valid PNG logo and ignores a broken one', async () => {
    const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    await expect(buildPosterPdf('S', url, { logoDataUrl: png1x1 })).resolves.toBeInstanceOf(Uint8Array)
    await expect(buildPosterPdf('S', url, { logoDataUrl: 'data:image/png;base64,AAAA' })).resolves.toBeInstanceOf(Uint8Array)
  })
})

describe('printer tools', () => {
  it('builds each test page', async () => {
    expect((await PDFDocument.load(await buildTestPdf('standard', 'P'))).getPageCount()).toBe(1)
    expect((await PDFDocument.load(await buildTestPdf('duplex', 'P'))).getPageCount()).toBe(2)
    expect((await PDFDocument.load(await buildTestPdf('alignment', 'P'))).getPageCount()).toBe(1)
  })
  it('warns when a job needs something the chosen printer cannot do', () => {
    const s = loadSettings(JSON.stringify({ bwPrinter: 'Laser', printerCaps: { Laser: { bwOnly: true, noDuplex: true } } }))
    expect(printerWarning(s, { color: true, duplex: false })).toMatch(/black & white only/)
    expect(printerWarning(s, { color: false, duplex: true })).toMatch(/one-sided only/)
    expect(printerWarning(s, { color: false, duplex: false })).toBeUndefined()
  })
  it('old settings (before Phase 5) still load', () => {
    const s = loadSettings(JSON.stringify({ bwPrinter: 'HP', colorPrinter: '', autoPrint: true, sound: false }))
    expect(s).toMatchObject({ bwPrinter: 'HP', autoPrint: true, sound: false, printerCaps: {} })
    expect(s.poster.headline).toBe('Scan to print')
    expect(loadSettings('not json').bwPrinter).toBe('')
  })
})

describe('plans and feature flags', () => {
  it('live entitlements are unchanged', () => {
    expect(PLAN_LIMITS).toEqual({ free: 100, pro: 10000 })
    expect(PRO_PRICE_PAISE).toEqual({ monthly: 19900, yearly: 149900 })
  })
  it('multi-branch and the Business plan stay off', () => {
    expect(FEATURES).toEqual({ multiBranch: false, businessPlan: false })
    expect(isEnabled('businessPlan')).toBe(false)
    expect(PROPOSED_BUSINESS_PLAN.status).toBe('proposed')
  })
  it('no Starter plan and no Business pricing anywhere in the product UI or database', () => {
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process')
    const r = spawnSync('git', ['grep', '-n', '-i', '-E', 'starter|₹ ?99\\b|₹ ?499|\\b49900\\b|\\b9900\\b', '--', 'apps/web/src', 'apps/desktop/src', 'supabase/migrations', 'supabase/functions'], {
      cwd: root,
      encoding: 'utf8',
    })
    expect(r.stdout.trim()).toBe('')
    const sql = readFileSync(join(root, 'supabase', 'migrations', '20261212000000_plans_billing_upi.sql'), 'utf8')
    expect(sql).toMatch(/check \(plan in \('free', 'pro'\)\)/)
  })
})
