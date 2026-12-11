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

/** Price in paise/cents, charged per printed page side. Null if the shop set no price. */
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
// Plans. Keep limits in sync with public.plan_monthly_limit() in the
// plans migration. Prices are what the hosted service charges (in paise).
// ---------------------------------------------------------------------------
export type Plan = 'free' | 'pro'

export const PLAN_LIMITS: Record<Plan, number> = { free: 100, pro: 10000 }

export const PRO_PRICE_PAISE = { monthly: 19900, yearly: 149900 } as const

/** UPI VPA (virtual payment address) check: handle@bank, as accepted by UPI apps. */
const UPI_VPA_RE = /^[A-Za-z0-9._-]{1,256}@[A-Za-z][A-Za-z0-9.-]{1,64}$/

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
