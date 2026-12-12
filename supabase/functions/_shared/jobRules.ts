// Validation rules shared by the Edge Functions (Deno), the customer portal
// and the desktop app (Vite). Pure TypeScript only: no imports, no Deno or
// DOM APIs, so every runtime can load this exact file.
//
// The server is the authority: the portal uses these rules for friendly
// errors, the Edge Functions use them to actually reject requests.

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
export const MAX_PAGES = 300
export const MAX_COPIES = 50

export const PAPER_SIZES = ['A4', 'Letter', 'Legal'] as const
export type PaperSize = (typeof PAPER_SIZES)[number]

export const ORIENTATIONS = ['portrait', 'landscape'] as const
export type Orientation = (typeof ORIENTATIONS)[number]

export type JobStatus = 'uploading' | 'pending' | 'printing' | 'printed' | 'rejected' | 'expired'
export const TERMINAL_STATUSES: readonly JobStatus[] = ['printed', 'rejected', 'expired']

export interface PrintOptions {
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
  orientation: Orientation
}

export const DEFAULT_OPTIONS: PrintOptions = {
  copies: 1,
  color: false,
  duplex: false,
  paper: 'A4',
  orientation: 'portrait',
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const SHOP_ID_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/

/** Shop ids appear in URLs and storage paths: lowercase letters, digits, dashes. */
export function isValidShopId(id: unknown): id is string {
  return typeof id === 'string' && SHOP_ID_RE.test(id)
}

/** Turns "Nootan's Print Hub!" into "nootans-print-hub". */
export function slugifyShopId(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

// C0/C1 control characters, bidi overrides and zero-width characters.
const UNSAFE_CHARS_RE = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g

/** Customer display name: 1-60 visible characters, whitespace collapsed. */
export function cleanCustomerName(raw: unknown): Result<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'Name is required' }
  const name = raw.replace(UNSAFE_CHARS_RE, '').replace(/\s+/g, ' ').trim()
  if (name.length < 1) return { ok: false, error: 'Name is required' }
  if (name.length > 60) return { ok: false, error: 'Name must be 60 characters or fewer' }
  return { ok: true, value: name }
}

/** A safe display file name that always ends in .pdf (max 120 chars). */
export function cleanFileName(raw: unknown): string {
  const input = typeof raw === 'string' ? raw : ''
  const base = input.split(/[\\/]/).pop() ?? ''
  let stem = base
    .replace(UNSAFE_CHARS_RE, '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
  if (!stem) stem = 'document'
  return `${stem.slice(0, 115)}.pdf`
}

function isOneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}

/** Validates untrusted print options. Missing fields fall back to defaults. */
export function parsePrintOptions(raw: unknown): Result<PrintOptions> {
  if (raw === undefined || raw === null) return { ok: true, value: { ...DEFAULT_OPTIONS } }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Invalid print options' }
  const o = raw as Record<string, unknown>
  const out: PrintOptions = { ...DEFAULT_OPTIONS }

  if (o.copies !== undefined) {
    if (typeof o.copies !== 'number' || !Number.isInteger(o.copies) || o.copies < 1 || o.copies > MAX_COPIES) {
      return { ok: false, error: `Copies must be a whole number from 1 to ${MAX_COPIES}` }
    }
    out.copies = o.copies
  }
  for (const key of ['color', 'duplex'] as const) {
    if (o[key] !== undefined) {
      if (typeof o[key] !== 'boolean') return { ok: false, error: `Invalid value for ${key}` }
      out[key] = o[key] as boolean
    }
  }
  if (o.paper !== undefined) {
    if (!isOneOf(PAPER_SIZES, o.paper)) return { ok: false, error: 'Unsupported paper size' }
    out.paper = o.paper
  }
  if (o.orientation !== undefined) {
    if (!isOneOf(ORIENTATIONS, o.orientation)) return { ok: false, error: 'Unsupported orientation' }
    out.orientation = o.orientation
  }
  return { ok: true, value: out }
}

/** True if the bytes look like a PDF (header within the first 1 KB, per spec tolerance). */
export function isPdfMagic(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length - 5, 1024)
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true
    }
  }
  return false
}

/** Sheets of paper used (for display and pricing). */
export function sheetsFor(pages: number, opts: Pick<PrintOptions, 'copies' | 'duplex'>): number {
  const perCopy = opts.duplex ? Math.ceil(pages / 2) : pages
  return perCopy * opts.copies
}

/** Price in paise/cents, charged per printed page side. Null if the shop set no price.
 *  Kept for compatibility; estimateCharge() adds duplex rates and paper extras. */
export function priceFor(
  pages: number,
  opts: Pick<PrintOptions, 'copies' | 'color'>,
  rates: { bw: number | null; color: number | null },
): number | null {
  const rate = opts.color ? rates.color : rates.bw
  if (rate === null || rate === undefined) return null
  return pages * opts.copies * rate
}

// ---------------------------------------------------------------------------
// Page ranges ("1-3, 5, 8-"): 1-based, inclusive. Kept in sync with the
// desktop's Rust normalize_page_ranges() (which accepts closed ranges only).
// ---------------------------------------------------------------------------
export const MAX_RANGE_SPEC = 100
const MAX_RANGE_PARTS = 50

type Range = [number, number | null] // null end = "to the last page"

function parseRangeParts(raw: string): Result<Range[]> {
  const spec = raw.trim()
  if (spec.length > MAX_RANGE_SPEC) return { ok: false, error: 'Page range is too long' }
  const parts = spec.split(',').map(p => p.trim())
  if (parts.length > MAX_RANGE_PARTS) return { ok: false, error: 'Too many page ranges' }
  const out: Range[] = []
  for (const part of parts) {
    const m = /^(\d{1,5})(?:\s*-\s*(\d{1,5})?)?$/.exec(part)
    if (!m) return { ok: false, error: `"${part.slice(0, 20)}" is not a page or range (example: 1-3, 5)` }
    const a = Number(m[1])
    const open = part.includes('-') && m[2] === undefined
    const b = open ? null : m[2] !== undefined ? Number(m[2]) : a
    if (a < 1 || (b !== null && b < a)) return { ok: false, error: `"${part}" is not a valid range` }
    out.push([a, b])
  }
  return { ok: true, value: out }
}

function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const merged: [number, number][] = []
  for (const [a, b] of sorted) {
    const last = merged[merged.length - 1]
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b)
    else merged.push([a, b])
  }
  return merged
}

const formatRanges = (rs: [number, number][]) => rs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(',')

/**
 * Checks the syntax of a page selection before the page count is known
 * (create-job). Empty or "all" means every page (null).
 */
export function parsePageRanges(raw: unknown): Result<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null }
  if (typeof raw !== 'string') return { ok: false, error: 'Invalid page range' }
  if (raw.trim() === '' || /^all$/i.test(raw.trim())) return { ok: true, value: null }
  const parts = parseRangeParts(raw)
  if (!parts.ok) return parts
  return { ok: true, value: parts.value.map(([a, b]) => (b === null ? `${a}-` : a === b ? `${a}` : `${a}-${b}`)).join(',') }
}

export interface PageSelection {
  /** Normalised closed ranges, or null when every page is selected. */
  ranges: string | null
  /** Number of pages that will be printed (per copy). */
  count: number
}

/** Resolves a selection against the real page count (submit-job, desktop, portal). */
export function resolvePageRanges(raw: string | null | undefined, pageCount: number): Result<PageSelection> {
  if (!Number.isInteger(pageCount) || pageCount < 1) return { ok: false, error: 'Unknown page count' }
  const parsed = parsePageRanges(raw ?? null)
  if (!parsed.ok) return parsed
  if (parsed.value === null) return { ok: true, value: { ranges: null, count: pageCount } }
  const parts = parseRangeParts(parsed.value)
  if (!parts.ok) return parts
  const closed: [number, number][] = []
  for (const [a, b] of parts.value) {
    const end = b ?? pageCount
    if (a > pageCount || end > pageCount) {
      return { ok: false, error: `The document has ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}; page ${Math.max(a, end)} does not exist` }
    }
    closed.push([a, end])
  }
  const merged = mergeRanges(closed)
  const count = merged.reduce((n, [a, b]) => n + b - a + 1, 0)
  return { ok: true, value: { ranges: count === pageCount ? null : formatRanges(merged), count } }
}

// ---------------------------------------------------------------------------
// Pricing (all amounts in paise, integers only: deterministic, no floats).
// A "side" is one printed page face; a "sheet" is one piece of paper.
// ---------------------------------------------------------------------------
export interface PricingConfig {
  /** Per printed side, one-sided. null = shop has not set a price. */
  bw: number | null
  color: number | null
  /** Per printed side when printing two-sided; null = same as one-sided. */
  bwDuplex?: number | null
  colorDuplex?: number | null
  /** Extra per sheet for larger paper; A4 never has an extra. */
  letterExtra?: number | null
  legalExtra?: number | null
}

export const MAX_PRICE_PAISE = 100000

export interface ChargeInput {
  pages: number // selected pages per copy
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
}

export interface ChargeBreakdown {
  sides: number
  sheets: number
  ratePerSide: number
  paperExtraPerSheet: number
  /** Total estimated charge in paise. */
  total: number
}

/** Shop prices from the database row (or RPC) as a PricingConfig. */
export function pricingFromShop(s: {
  price_bw_paise: number | null
  price_color_paise: number | null
  price_bw_duplex_paise?: number | null
  price_color_duplex_paise?: number | null
  price_letter_extra_paise?: number | null
  price_legal_extra_paise?: number | null
}): PricingConfig {
  return {
    bw: s.price_bw_paise,
    color: s.price_color_paise,
    bwDuplex: s.price_bw_duplex_paise ?? null,
    colorDuplex: s.price_color_duplex_paise ?? null,
    letterExtra: s.price_letter_extra_paise ?? null,
    legalExtra: s.price_legal_extra_paise ?? null,
  }
}

/**
 * Estimated charge for a job. Returns null when the shop has not set a price
 * for this kind of print. This is an ESTIMATE for display and reports: what
 * was actually paid is recorded separately by the shop.
 */
export function estimateCharge(input: ChargeInput, pricing: PricingConfig): ChargeBreakdown | null {
  const { pages, copies } = input
  if (!Number.isInteger(pages) || pages < 1 || !Number.isInteger(copies) || copies < 1) return null
  const base = input.color ? pricing.color : pricing.bw
  if (base === null || base === undefined) return null
  const duplexRate = input.color ? pricing.colorDuplex : pricing.bwDuplex
  const ratePerSide = input.duplex && duplexRate !== null && duplexRate !== undefined ? duplexRate : base
  const paperExtraPerSheet =
    input.paper === 'Letter' ? (pricing.letterExtra ?? 0) : input.paper === 'Legal' ? (pricing.legalExtra ?? 0) : 0
  const sides = pages * copies
  const sheets = sheetsFor(pages, input)
  return { sides, sheets, ratePerSide, paperExtraPerSheet, total: sides * ratePerSide + sheets * paperExtraPerSheet }
}

/**
 * Parses a rupee amount typed by a shop ("2", "1.5", "₹ 10.25") into paise
 * without floating-point rounding. Empty = no price (null).
 */
export function parseRupees(raw: string, max = MAX_PRICE_PAISE): Result<number | null> {
  const v = raw.replace(/[₹\s,]/g, '').replace(/^rs\.?/i, '')
  if (v === '') return { ok: true, value: null }
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(v)
  if (!m) return { ok: false, error: 'Enter an amount like 2 or 1.50' }
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  if (paise > max) return { ok: false, error: `Maximum is ₹${max / 100}` }
  return { ok: true, value: paise }
}

/** Paise to the text shown in a price input ("1.5" -> "1.50"). */
export function rupeesInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return ''
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2)
}

// ---------------------------------------------------------------------------
// Payments. A UPI deep link only opens the customer's app: it proves nothing.
//   unpaid      nothing recorded (default)
//   unverified  the customer says they paid; the shop has not checked yet
//   paid        the shop confirmed it received the money (UPI or cash)
// ---------------------------------------------------------------------------
export type PaymentStatus = 'unpaid' | 'unverified' | 'paid'
export const PAYMENT_STATUSES: readonly PaymentStatus[] = ['unpaid', 'unverified', 'paid']
export type PaymentMethod = 'upi' | 'cash' | 'other'
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['upi', 'cash', 'other']

// ---------------------------------------------------------------------------
// Plans. Keep limits in sync with public.plan_monthly_limit() in the
// plans migration. Prices are what the hosted service charges (in paise).
// ---------------------------------------------------------------------------
export type Plan = 'free' | 'pro'

export const PLAN_LIMITS: Record<Plan, number> = { free: 100, pro: 10000 }

export const PRO_PRICE_PAISE = { monthly: 19900, yearly: 149900 } as const

/** UPI VPA (virtual payment address) check: handle@bank, as accepted by UPI apps. */
// Same limits as the database check (PostgreSQL regex repetition max is 255).
const UPI_VPA_RE = /^[A-Za-z0-9._-]{1,255}@[A-Za-z][A-Za-z0-9.-]{1,64}$/

export function isValidUpiVpa(v: unknown): v is string {
  return typeof v === 'string' && UPI_VPA_RE.test(v)
}

/**
 * upi://pay deep link (NPCI "UPI linking specification"): opens the
 * customer's UPI app with payee and amount filled in. Money goes straight
 * from customer to shop; QR Print never handles it.
 */
export function upiPayLink(opts: { vpa: string; name: string; amountPaise: number; note: string }): string {
  if (!isValidUpiVpa(opts.vpa)) throw new Error('Invalid UPI ID')
  if (!Number.isInteger(opts.amountPaise) || opts.amountPaise <= 0) throw new Error('Invalid amount')
  const params = new URLSearchParams({
    pa: opts.vpa,
    pn: opts.name.replace(UNSAFE_CHARS_RE, '').slice(0, 50),
    am: (opts.amountPaise / 100).toFixed(2),
    cu: 'INR',
    tn: opts.note.replace(UNSAFE_CHARS_RE, '').slice(0, 50),
  })
  return `upi://pay?${params.toString().replace(/\+/g, '%20')}`
}

export function formatMoney(paise: number, currency = 'INR', locale = 'en-IN'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(paise / 100)
}
