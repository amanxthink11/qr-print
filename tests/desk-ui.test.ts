// PrintMonk Desk UI regression tests: each job state offers exactly the safe
// actions, and wording never claims paper came out. Rendered with
// react-dom/server (no DOM, no Tauri, no network).
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import JobCard from '../apps/desktop/src/components/JobCard.tsx'
import type { JobView } from '../apps/desktop/src/lib/printFlow.ts'
import type { Job } from '../apps/desktop/src/lib/supabase.ts'
import { buildTestPagePdf } from '../apps/desktop/src/lib/testPage.ts'

const job = (status: Job['status']): Job => ({
  id: 'job-1',
  shop_id: 'aman-singh',
  customer_name: 'Asha',
  file_name: 'notes.pdf',
  storage_path: 'aman-singh/job-1.pdf',
  size_bytes: 1000,
  page_count: 3,
  copies: 2,
  color: true,
  duplex: true,
  paper: 'A4',
  orientation: 'portrait',
  status,
  reject_reason: null,
  file_deleted_at: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  expires_at: new Date().toISOString(),
  page_ranges: null,
  selected_pages: null,
  estimated_paise: null,
  payment_status: 'unpaid',
  payment_method: null,
  payment_amount_paise: null,
  payment_claimed_at: null,
  payment_confirmed_at: null,
})

const noop = () => {}
function card(view: JobView, status: Job['status'], message?: { tone: 'ok' | 'warn' | 'error' | 'info'; text: string }) {
  return renderToString(
    createElement(JobCard, {
      job: job(status),
      view,
      busy: view === 'printingHere',
      message,
      printerName: 'HP Smart Tank',
      onPrint: noop,
      onRetryUncertain: noop,
      onReprint: noop,
      onConfirmPrinted: noop,
      onReject: noop,
      onRequeue: noop,
    }),
  ).replace(/<!-- -->/g, '') // React SSR text separators
}
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)/g)].map(m => m[1].replace(/&amp;/g, '&').trim()).filter(Boolean)

describe('job card actions per state', () => {
  it('ready: Print and Reject', () => {
    expect(buttons(card('ready', 'pending'))).toEqual(['Print', 'Reject'])
  })

  it('safe retry: Try again, and Print anyway only when the printer reported a problem', () => {
    expect(buttons(card('retrySafe', 'pending', { tone: 'error', text: 'Could not download the document' }))).toEqual(['Try again', 'Reject'])
    expect(buttons(card('retrySafe', 'pending', { tone: 'error', text: 'Printer is not ready: out of paper. Nothing was sent.' }))).toEqual([
      'Try again',
      'Print anyway',
      'Reject',
    ])
  })

  it('needs attention: never a one-click Print; confirm or a guarded "Print again…"', () => {
    const b = buttons(card('needsAttention', 'printing'))
    expect(b).toEqual(['It printed: confirm', 'Print again…', 'Reject'])
    expect(b).not.toContain('Print')
  })

  it('waiting in the Windows queue: same guarded actions', () => {
    expect(buttons(card('waitingInQueue', 'printing'))).toEqual(['It printed: confirm', 'Print again…', 'Reject'])
  })

  it('printing on another PC: only a guarded "Back to queue…"', () => {
    expect(buttons(card('printingElsewhere', 'printing'))).toEqual(['Back to queue…'])
  })

  it('sent: says "Sent to printer", asks a person to confirm, allows reprint', () => {
    const html = card('sent', 'printed')
    expect(html).toContain('Sent to printer')
    expect(buttons(html)).toEqual(['Confirm printed', 'Reprint'])
  })

  it('printing here: no buttons, a live status', () => {
    const html = card('printingHere', 'printing')
    expect(buttons(html)).toEqual([])
    expect(html).toContain('aria-live="polite"')
  })

  it('confirmed and rejected: no actions', () => {
    expect(buttons(card('confirmed', 'printed'))).toEqual([])
    expect(buttons(card('rejected', 'rejected'))).toEqual([])
  })

  it('shows every print option and lets the shop adjust them', () => {
    const html = card('ready', 'pending')
    for (const t of ['3 pages', '2 copies', 'Colour', 'Two-sided', 'A4 portrait', '4 sheets', 'Adjust print options']) expect(html).toContain(t)
    expect(html).toContain('Printer: HP Smart Tank')
  })

  it('never claims paper came out automatically', () => {
    for (const [view, status] of [['sent', 'printed'], ['needsAttention', 'printing'], ['waitingInQueue', 'printing']] as const) {
      const html = card(view, status).toLowerCase()
      expect(html).not.toContain('printed successfully')
      expect(html).not.toMatch(/>printed</)
    }
  })

  it('errors and warnings are announced to screen readers', () => {
    expect(card('retrySafe', 'pending', { tone: 'error', text: 'x' })).toContain('role="alert"')
    expect(card('sent', 'printed', { tone: 'ok', text: 'x' })).toContain('role="status"')
  })
})

describe('printer test page', () => {
  it('is a one-page A4 PDF naming the printer', async () => {
    const bytes = await buildTestPagePdf('HP Smart Tank 580', new Date('2026-12-12T10:00:00Z'))
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    expect(Math.round(doc.getPage(0).getWidth())).toBe(595)
    expect(doc.getTitle()).toBe('PrintMonk test page')
  })
})

describe('Phase 5: payments, page ranges and printer warnings on the job card', () => {
  const render = (j: Job, extra: Record<string, unknown> = {}) =>
    renderToString(
      createElement(JobCard, {
        job: j,
        view: 'sent',
        busy: false,
        printerName: 'HP',
        onPrint: noop,
        onRetryUncertain: noop,
        onReprint: noop,
        onConfirmPrinted: noop,
        onReject: noop,
        onRequeue: noop,
        onSetPayment: noop,
        ...extra,
      }),
    ).replace(/<!-- -->/g, '')

  it('unpaid: shows the estimate and a "Mark paid" action, never "Paid"', () => {
    const html = render({ ...job('printed'), estimated_paise: 1200 })
    expect(html).toContain('Not paid')
    expect(html).toContain('Estimate ₹12.00')
    expect(buttons(html)).toContain('Mark paid…')
    expect(html).not.toMatch(/>Paid /)
  })

  it('unverified: tells the shop to check its UPI app, offers "Not received"', () => {
    const html = render({ ...job('printed'), estimated_paise: 1200, payment_status: 'unverified' })
    expect(html).toContain('Customer says paid: check your UPI app')
    expect(buttons(html)).toEqual(expect.arrayContaining(['Mark paid…', 'Not received']))
  })

  it('paid: shows the amount received and method, with Undo', () => {
    const html = render({ ...job('printed'), payment_status: 'paid', payment_method: 'upi', payment_amount_paise: 1000, payment_confirmed_at: new Date().toISOString() })
    expect(html).toContain('Paid ₹10.00 · UPI')
    expect(buttons(html)).toContain('Undo')
    expect(buttons(html)).not.toContain('Mark paid…')
  })

  it('rejected unpaid jobs show no payment controls', () => {
    expect(render({ ...job('rejected') }, { view: 'rejected' })).not.toContain('payment-bar')
  })

  it('shows the selected pages and the sheets they use', () => {
    const html = render({ ...job('pending'), page_count: 20, page_ranges: '1-3,5', selected_pages: 4, copies: 1, duplex: false }, { view: 'ready' })
    expect(html).toContain('Pages 1-3,5 (4 of 20)')
    expect(html).toContain('4 sheets')
    expect(html).toContain('Pages (blank = all)')
  })

  it('shows the printer capability warning and a Preview action', () => {
    const html = render({ ...job('pending') }, { view: 'ready', printerWarning: 'HP is set as black & white only', onPreview: noop })
    expect(html).toContain('HP is set as black &amp; white only')
    expect(buttons(html)).toContain('Preview')
  })
})
describe('Pre-pilot fixes: settings against an older server', () => {
  const baseShop = {
    id: 'aman-singh', owner_id: 'o', name: 'Aman Singh', accepting_jobs: true, price_bw_paise: 500, price_color_paise: 1000,
    last_seen_at: null, created_at: '', plan: 'free', plan_expires_at: null, upi_vpa: null, upi_name: null,
  }

  it('price editor shows only basic prices until the server has the new columns', async () => {
    const { default: PricingEditor } = await import('../apps/desktop/src/components/PricingEditor.tsx')
    const old = renderToString(createElement(PricingEditor, { shop: baseShop as never, onShopChange: noop })).replace(/<!-- -->/g, '')
    expect(old).toContain('B&amp;W, per page')
    expect(old).not.toContain('two-sided, per side')
    expect(old).toContain('available after the next server update')
    const upgraded = { ...baseShop, price_bw_duplex_paise: 800, price_color_duplex_paise: null, price_letter_extra_paise: null, price_legal_extra_paise: null }
    const html = renderToString(createElement(PricingEditor, { shop: upgraded as never, onShopChange: noop })).replace(/<!-- -->/g, '')
    expect(html).toContain('B&amp;W two-sided, per side')
    expect(html).not.toContain('available after the next server update')
  })

  it('database errors become sentences a shop can act on', async () => {
    const { friendlySaveError } = await import('../apps/desktop/src/lib/errors.ts')
    expect(friendlySaveError('invalid regular expression: invalid repetition count(s)')).toMatch(/fixed in the next server update/)
    expect(friendlySaveError("Could not find the 'price_bw_duplex_paise' column of 'shops' in the schema cache")).toMatch(/needs the next server update/)
    expect(friendlySaveError('new row violates check constraint "x"')).toMatch(/not allowed/)
    expect(friendlySaveError('TypeError: Failed to fetch')).toMatch(/No connection/)
  })

  it('UPI note has a space before the brand-name sentence', async () => {
    const { default: SettingsPanel } = await import('../apps/desktop/src/components/SettingsPanel.tsx')
    const html = renderToString(
      createElement(SettingsPanel, { shop: baseShop as never, onShopChange: noop, settings: { autoPrint: false, sound: true } as never, updateSettings: noop }),
    ).replace(/<!-- -->/g, '')
    expect(html).toMatch(/your account: PrintMonk takes no commission/)
  })
})