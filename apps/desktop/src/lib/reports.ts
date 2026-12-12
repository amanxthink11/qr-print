// Pure helpers for the shop's daily report (tested in tests/business.test.ts).
// Rule: ESTIMATED charges (from the price list) and CONFIRMED payments (what
// the shop marked as received) are always shown separately, never summed.
import type { DailyStats } from './supabase'

export type Totals = Omit<DailyStats, 'shop_id' | 'day'>

const ZERO: Totals = {
  jobs_received: 0,
  jobs_printed: 0,
  jobs_rejected: 0,
  sides_printed: 0,
  sheets_printed: 0,
  estimated_paise: 0,
  printed_without_price: 0,
  paid_jobs: 0,
  confirmed_paise: 0,
  unverified_jobs: 0,
  outstanding_paise: 0,
}

export function sumStats(rows: readonly DailyStats[]): Totals {
  const t = { ...ZERO }
  for (const r of rows) for (const k of Object.keys(ZERO) as (keyof Totals)[]) t[k] += Number(r[k]) || 0
  return t
}

/** Calendar date in India (YYYY-MM-DD), the day boundary the database uses. */
export function istDate(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600_000)
  return ist.toISOString().slice(0, 10)
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** One row per day in [from, to], filling days with no jobs with zeros. */
export function fillDays(rows: readonly DailyStats[], from: string, to: string, shopId = ''): DailyStats[] {
  const byDay = new Map(rows.map(r => [r.day.slice(0, 10), r]))
  const out: DailyStats[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(byDay.get(d) ?? { shop_id: shopId, day: d, ...ZERO })
  return out
}

/** Short notes that keep the figures honest. */
export function reportNotes(t: Totals): string[] {
  const notes: string[] = []
  if (t.printed_without_price > 0) {
    notes.push(`${t.printed_without_price} printed ${t.printed_without_price === 1 ? 'job has' : 'jobs have'} no estimate (no price was set when it arrived).`)
  }
  if (t.unverified_jobs > 0) {
    notes.push(`${t.unverified_jobs} ${t.unverified_jobs === 1 ? 'customer says they have' : 'customers say they have'} paid: check your UPI app, then mark the job paid.`)
  }
  return notes
}

// ---------------------------------------------------------------------------
// Plan usage (Free 100 / Pro 10,000 jobs a month; India calendar month)
// ---------------------------------------------------------------------------
export interface UsageView {
  pct: number
  left: number
  level: 'ok' | 'warn' | 'full'
  resetsOn: string // YYYY-MM-DD (India)
  daysToReset: number
  expiryDays: number | null // Pro: days until paid-until date
}

export function usageView(
  b: { jobs_this_month: number; monthly_limit: number; plan: 'free' | 'pro'; plan_expires_at: string | null },
  now: Date,
): UsageView {
  const pct = b.monthly_limit > 0 ? Math.min(100, Math.floor((b.jobs_this_month / b.monthly_limit) * 100)) : 100
  const left = Math.max(0, b.monthly_limit - b.jobs_this_month)
  const today = istDate(now)
  const [y, m] = today.split('-').map(Number)
  const resetsOn = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1)).toISOString().slice(0, 10)
  const daysToReset = Math.round((Date.parse(`${resetsOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000)
  const expiryDays =
    b.plan === 'pro' && b.plan_expires_at ? Math.max(0, Math.ceil((Date.parse(b.plan_expires_at) - now.getTime()) / 86400_000)) : null
  return { pct, left, level: left === 0 ? 'full' : pct >= 80 ? 'warn' : 'ok', resetsOn, daysToReset, expiryDays }
}
