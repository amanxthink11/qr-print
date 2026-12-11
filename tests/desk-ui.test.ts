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
