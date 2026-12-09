import QRCode from 'qrcode'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export function qrDataUrl(text: string, width = 480): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width, errorCorrectionLevel: 'M' })
}

/** Strips characters the built-in PDF font (WinAnsi) can't draw. */
function winAnsi(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim()
}

/** An A4 counter poster: shop name, big QR code, the link. */
export async function buildPosterPdf(shopName: string, url: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  const { width } = page.getSize()
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const regular = await doc.embedFont(StandardFonts.Helvetica)

  // Decode the data URL by hand: the app's CSP does not allow fetch(data:).
  const b64 = (await qrDataUrl(url, 1200)).split(',')[1]
  const qr = await doc.embedPng(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))

  const center = (text: string, size: number, y: number, font = regular) => {
    const w = font.widthOfTextAtSize(text, size)
    page.drawText(text, { x: (width - w) / 2, y, size, font, color: rgb(0.06, 0.09, 0.16) })
  }

  const name = winAnsi(shopName) || 'Print Shop'
  center('Scan to print', 40, 740, bold)
  center(name.length > 40 ? `${name.slice(0, 39)}...` : name, 22, 700)
  const qrSize = 380
  page.drawImage(qr, { x: (width - qrSize) / 2, y: 280, width: qrSize, height: qrSize })
  center('1. Scan the code   2. Choose your file   3. Collect your print', 13, 230)
  center('No app, no Wi-Fi password, no WhatsApp needed.', 12, 205)
  center(winAnsi(url), 11, 120)
  return doc.save()
}
