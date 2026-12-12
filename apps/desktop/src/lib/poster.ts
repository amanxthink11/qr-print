import QRCode from 'qrcode'
import { PDFDocument, StandardFonts, rgb, type PDFImage } from 'pdf-lib'
import { brand } from '@brand'
import type { PricingConfig } from '@rules'

export function qrDataUrl(text: string, width = 480): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width, errorCorrectionLevel: 'M' })
}

/** Strips characters the built-in PDF font (WinAnsi) can't draw. */
export function winAnsi(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim()
}

// ---------------------------------------------------------------------------
// Customisation (stored on this PC only; the QR code itself never changes)
// ---------------------------------------------------------------------------
export const POSTER_ACCENTS = ['#2563eb', '#0f766e', '#7c3aed', '#b91c1c', '#c2410c', '#111827'] as const
export const MAX_LOGO_BYTES = 300 * 1024

export interface PosterOptions {
  headline: string
  subline: string
  accent: string
  paper: 'A4' | 'A5'
  showPrices: boolean
  showUpi: boolean
  /** data:image/png|jpeg;base64,... (max 300 KB), or null. */
  logoDataUrl: string | null
}

export const DEFAULT_POSTER: PosterOptions = {
  headline: 'Scan to print',
  subline: 'No app, no Wi-Fi password, no WhatsApp needed.',
  accent: brand.colors.primary,
  paper: 'A4',
  showPrices: true,
  showUpi: true,
  logoDataUrl: null,
}

/** Clamps untrusted stored options to safe values. */
export function normalizePoster(o: Partial<PosterOptions> | undefined): PosterOptions {
  const v = { ...DEFAULT_POSTER, ...(o ?? {}) }
  const logoOk =
    typeof v.logoDataUrl === 'string' &&
    /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v.logoDataUrl) &&
    v.logoDataUrl.length <= Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 40
  return {
    headline: winAnsi(String(v.headline ?? '')).slice(0, 30) || DEFAULT_POSTER.headline,
    subline: winAnsi(String(v.subline ?? '')).slice(0, 70),
    accent: /^#[0-9a-f]{6}$/i.test(String(v.accent)) ? v.accent : DEFAULT_POSTER.accent,
    paper: v.paper === 'A5' ? 'A5' : 'A4',
    showPrices: v.showPrices !== false,
    showUpi: v.showUpi !== false,
    logoDataUrl: logoOk ? v.logoDataUrl : null,
  }
}

const rs = (paise: number) => `Rs ${paise % 100 === 0 ? paise / 100 : (paise / 100).toFixed(2)}`

/** Price lines for the poster ("B&W Rs 2 per page", ...). Empty when no prices set. */
export function priceLines(p: PricingConfig | undefined): string[] {
  if (!p) return []
  const lines: string[] = []
  if (p.bw !== null && p.bw !== undefined) lines.push(`B&W ${rs(p.bw)} per page`)
  if (p.color !== null && p.color !== undefined) lines.push(`Colour ${rs(p.color)} per page`)
  if (p.bwDuplex !== null && p.bwDuplex !== undefined) lines.push(`Two-sided B&W ${rs(p.bwDuplex)} per side`)
  if (p.colorDuplex !== null && p.colorDuplex !== undefined) lines.push(`Two-sided colour ${rs(p.colorDuplex)} per side`)
  return lines
}

/**
 * Poster wording. The QR code always encodes `url` exactly as given: the
 * shop's /s/<id> link on the current portal domain, so new posters and the
 * ones already on counters lead to the same page.
 */
export function posterCopy(shopName: string, url: string, opts: Partial<PosterOptions> = {}) {
  const o = normalizePoster(opts)
  const name = winAnsi(shopName) || 'Print Shop'
  return {
    heading: o.headline,
    shopName: name.length > 40 ? `${name.slice(0, 39)}...` : name,
    steps: '1. Scan the code   2. Choose your file   3. Collect your print',
    note: o.subline,
    url: winAnsi(url),
    footer: `${brand.name}  |  ${brand.tagline}`,
  }
}

const hex = (h: string) => {
  const n = parseInt(h.slice(1), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0))

export interface PosterExtras {
  pricing?: PricingConfig
  /** Shop accepts UPI (Pro + UPI ID set). */
  upiEnabled?: boolean
}

/**
 * A counter poster: accent band, optional logo, shop name, big QR code,
 * prices, link. "A4" = one portrait A4 poster. "A5" = two A5 counter cards
 * side by side on one landscape A4 sheet, with a cut line (shops print on A4).
 */
export async function buildPosterPdf(
  shopName: string,
  url: string,
  options: Partial<PosterOptions> = {},
  extras: PosterExtras = {},
): Promise<Uint8Array> {
  const o = normalizePoster(options)
  const doc = await PDFDocument.create()
  doc.setTitle(`${brand.name} poster`)
  doc.setCreator(brand.deskName)
  const a5 = o.paper === 'A5'
  const page = doc.addPage(a5 ? [841.89, 595.28] : [595.28, 841.89])
  const halves = a5 ? [0, 420.945] : [0]
  for (const x0 of halves) await drawPoster(doc, page, x0, a5 ? 420.945 : 595.28, page.getHeight(), a5 ? 0.705 : 1, shopName, url, o, extras)
  if (a5) {
    page.drawLine({
      start: { x: 420.945, y: 10 },
      end: { x: 420.945, y: page.getHeight() - 10 },
      thickness: 0.5,
      color: rgb(0.6, 0.6, 0.6),
      dashArray: [4, 4],
    })
  }
  return doc.save()
}

async function drawPoster(
  doc: PDFDocument,
  page: ReturnType<PDFDocument['addPage']>,
  x0: number,
  width: number,
  height: number,
  k: number,
  shopName: string,
  url: string,
  o: PosterOptions,
  extras: PosterExtras,
) {
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const dark = hex(brand.colors.dark)
  const accent = hex(o.accent)

  // Decode data URLs by hand: the app's CSP does not allow fetch(data:).
  const qr = await doc.embedPng(b64ToBytes((await qrDataUrl(url, 1200)).split(',')[1]))
  let logo: PDFImage | null = null
  if (o.logoDataUrl) {
    const [meta, data] = o.logoDataUrl.split(',')
    try {
      logo = meta.includes('png') ? await doc.embedPng(b64ToBytes(data)) : await doc.embedJpg(b64ToBytes(data))
    } catch {
      logo = null // a broken image never blocks the poster
    }
  }

  const center = (text: string, size: number, y: number, font = regular, color = dark) => {
    if (!text) return
    let s = size * k
    // Shrink long lines to fit the poster width.
    while (s > 6 && font.widthOfTextAtSize(text, s) > width - 30) s -= 0.5
    const w = font.widthOfTextAtSize(text, s)
    page.drawText(text, { x: x0 + (width - w) / 2, y, size: s, font, color })
  }

  const copy = posterCopy(shopName, url, o)
  const band = 120 * k
  page.drawRectangle({ x: x0, y: height - band, width, height: band, color: accent })
  center(copy.heading, 40, height - 78 * k, bold, rgb(1, 1, 1))

  let y = height - band - 50 * k
  if (logo) {
    const maxH = 60 * k
    const maxW = 200 * k
    const scale = Math.min(maxW / logo.width, maxH / logo.height)
    const w = logo.width * scale
    const h = logo.height * scale
    page.drawImage(logo, { x: x0 + (width - w) / 2, y: y - h + 20 * k, width: w, height: h })
    y -= h + 10 * k
  }
  center(copy.shopName, 24, y, bold)

  const qrSize = 340 * k
  const qrY = y - 40 * k - qrSize
  page.drawRectangle({ x: x0 + (width - qrSize) / 2 - 12 * k, y: qrY - 12 * k, width: qrSize + 24 * k, height: qrSize + 24 * k, borderColor: accent, borderWidth: 3 })
  page.drawImage(qr, { x: x0 + (width - qrSize) / 2, y: qrY, width: qrSize, height: qrSize })

  let ty = qrY - 45 * k
  center(copy.steps, 13, ty)
  ty -= 22 * k
  center(copy.note, 12, ty)
  const prices = o.showPrices ? priceLines(extras.pricing) : []
  if (prices.length) {
    ty -= 30 * k
    center(prices.slice(0, 2).join('     '), 14, ty, bold)
    if (prices.length > 2) {
      ty -= 20 * k
      center(prices.slice(2).join('     '), 12, ty)
    }
  }
  if (o.showUpi && extras.upiEnabled) {
    ty -= 24 * k
    center('Pay by UPI or cash at the counter', 12, ty, bold, accent)
  }
  center(copy.url, 11, 95 * k)
  center(copy.footer, 12, 50 * k, bold, accent)
}
