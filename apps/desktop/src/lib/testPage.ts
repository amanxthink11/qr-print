// One-page printer test sheet: border for margin checks, colour and grey
// swatches, line widths and text sizes. Generated locally with pdf-lib.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { brand } from '@brand'

const ascii = (s: string) => s.replace(/[^\x20-\x7e]/g, '?')

export async function buildTestPagePdf(printerName: string, when = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${brand.name} test page`)
  doc.setCreator(brand.deskName)
  const page = doc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const dark = rgb(0.06, 0.09, 0.16)

  // 10 mm border (28.35 pt): every edge should be visible on paper.
  page.drawRectangle({ x: 28.35, y: 28.35, width: width - 56.7, height: height - 56.7, borderColor: dark, borderWidth: 1 })

  page.drawText(`${brand.name} test page`, { x: 60, y: height - 90, size: 28, font: bold, color: dark })
  page.drawText(`Printer: ${ascii(printerName || 'system default')}`, { x: 60, y: height - 120, size: 12, font: regular, color: dark })
  page.drawText(`Printed: ${when.toISOString().replace('T', ' ').slice(0, 19)} UTC`, { x: 60, y: height - 138, size: 12, font: regular, color: dark })
  page.drawText('If you can read this page and see all four edges of the border, printing works.', {
    x: 60,
    y: height - 170,
    size: 11,
    font: regular,
    color: dark,
  })

  // Colour swatches (show as greys on a black & white printer).
  const swatches: [string, [number, number, number]][] = [
    ['Cyan', [0, 0.68, 0.94]],
    ['Magenta', [0.93, 0, 0.55]],
    ['Yellow', [1, 0.95, 0]],
    ['Black', [0, 0, 0]],
    ['Blue', [0.15, 0.39, 0.92]],
    ['Green', [0.06, 0.73, 0.51]],
  ]
  swatches.forEach(([name, [r, g, b]], i) => {
    const x = 60 + i * 80
    page.drawRectangle({ x, y: height - 270, width: 68, height: 68, color: rgb(r, g, b) })
    page.drawText(name, { x, y: height - 286, size: 9, font: regular, color: dark })
  })

  // Grey ramp.
  for (let i = 0; i <= 10; i++) {
    const v = i / 10
    page.drawRectangle({ x: 60 + i * 43, y: height - 360, width: 43, height: 40, color: rgb(v, v, v), borderColor: dark, borderWidth: 0.3 })
  }
  page.drawText('Grey ramp: 0% to 100%', { x: 60, y: height - 376, size: 9, font: regular, color: dark })

  // Line widths and text sizes.
  ;[0.25, 0.5, 1, 2, 4].forEach((w, i) => {
    page.drawLine({ start: { x: 60, y: height - 420 - i * 18 }, end: { x: 300, y: height - 420 - i * 18 }, thickness: w, color: dark })
    page.drawText(`${w} pt`, { x: 310, y: height - 424 - i * 18, size: 9, font: regular, color: dark })
  })
  ;[6, 8, 10, 12, 16].forEach((s, i) => {
    page.drawText(`Text ${s} pt  The quick brown fox`, { x: 60, y: height - 540 - i * 24, size: s, font: regular, color: dark })
  })

  page.drawText(`${brand.name}  |  ${brand.tagline}`, { x: 60, y: 60, size: 10, font: bold, color: rgb(0.15, 0.39, 0.92) })
  return doc.save()
}
