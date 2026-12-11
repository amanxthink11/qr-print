import QRCode from 'qrcode'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { brand } from '@brand'

export function qrDataUrl(text: string, width = 480): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width, errorCorrectionLevel: 'M' })
}

/** Strips characters the built-in PDF font (WinAnsi) can't draw. */
export function winAnsi(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim()
}

/**
 * Poster wording. The QR code always encodes `url` exactly as given: the
 * shop's /s/<id> link on the current portal domain, so new posters and the
 * ones already on counters lead to the same page.
 */
export function posterCopy(shopName: string, url: string) {
  const name = winAnsi(shopName) || 'Print Shop'
  return {
    heading: 'Scan to print',
    shopName: name.length > 40 ? `${name.slice(0, 39)}...` : name,
    steps: '1. Scan the code   2. Choose your file   3. Collect your print',
    note: 'No app, no Wi-Fi password, no WhatsApp needed.',
    url: winAnsi(url),
    footer: `${brand.name}  |  ${brand.tagline}`,
  }
}

const hex = (h: string) => {
  const n = parseInt(h.slice(1), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/** An A4 counter poster: brand band, shop name, big QR code, the link. */
export async function buildPosterPdf(shopName: string, url: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${brand.name} poster`)
  doc.setCreator(brand.deskName)
  const page = doc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const dark = hex(brand.colors.dark)
  const primary = hex(brand.colors.primary)

  // Decode the data URL by hand: the app's CSP does not allow fetch(data:).
  const b64 = (await qrDataUrl(url, 1200)).split(',')[1]
  const qr = await doc.embedPng(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))

  const center = (text: string, size: number, y: number, font = regular, color = dark) => {
    const w = font.widthOfTextAtSize(text, size)
    page.drawText(text, { x: (width - w) / 2, y, size, font, color })
  }

  const copy = posterCopy(shopName, url)

  // Brand band
  page.drawRectangle({ x: 0, y: height - 120, width, height: 120, color: primary })
  center(copy.heading, 40, height - 78, bold, rgb(1, 1, 1))

  center(copy.shopName, 24, 680, bold)
  const qrSize = 380
  page.drawRectangle({
    x: (width - qrSize) / 2 - 12,
    y: 268,
    width: qrSize + 24,
    height: qrSize + 24,
    borderColor: primary,
    borderWidth: 3,
  })
  page.drawImage(qr, { x: (width - qrSize) / 2, y: 280, width: qrSize, height: qrSize })
  center(copy.steps, 13, 230)
  center(copy.note, 12, 205)
  center(copy.url, 11, 120)
  center(copy.footer, 12, 60, bold, primary)
  return doc.save()
}
