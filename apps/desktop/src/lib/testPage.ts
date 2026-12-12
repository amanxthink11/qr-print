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

export type TestKind = 'standard' | 'duplex' | 'alignment'

export const TEST_KINDS: { kind: TestKind; label: string; hint: string }[] = [
  { kind: 'standard', label: 'Standard', hint: 'Colours, greys, lines and text on one page.' },
  { kind: 'duplex', label: 'Two-sided check', hint: 'Two pages printed two-sided: FRONT and BACK should be on the same sheet, both upright.' },
  { kind: 'alignment', label: 'Margins and scaling', hint: 'Rulers in millimetres: measure them to check the printer does not shrink pages.' },
]

/** Two pages: printed two-sided they should land on one sheet, both upright. */
export async function buildDuplexTestPdf(printerName: string, when = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${brand.name} two-sided test`)
  doc.setCreator(brand.deskName)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const dark = rgb(0.06, 0.09, 0.16)
  for (const side of ['FRONT', 'BACK'] as const) {
    const page = doc.addPage([595.28, 841.89])
    const { width, height } = page.getSize()
    const w = bold.widthOfTextAtSize(side, 96)
    page.drawText(side, { x: (width - w) / 2, y: height / 2, size: 96, font: bold, color: dark })
    // Arrow pointing to the top edge: both sides should point the same way.
    page.drawLine({ start: { x: width / 2, y: height - 260 }, end: { x: width / 2, y: height - 120 }, thickness: 6, color: dark })
    page.drawLine({ start: { x: width / 2 - 30, y: height - 150 }, end: { x: width / 2, y: height - 120 }, thickness: 6, color: dark })
    page.drawLine({ start: { x: width / 2 + 30, y: height - 150 }, end: { x: width / 2, y: height - 120 }, thickness: 6, color: dark })
    page.drawText('TOP', { x: width / 2 - 14, y: height - 100, size: 14, font: bold, color: dark })
    page.drawText(
      side === 'FRONT'
        ? 'Turn the sheet over: BACK should be on the other side, with its arrow pointing the same way.'
        : 'If this is on a separate sheet, the printer printed one-sided.',
      { x: 50, y: 200, size: 11, font: regular, color: dark },
    )
    page.drawText(`Printer: ${ascii(printerName || 'system default')}  |  ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
      x: 50,
      y: 60,
      size: 9,
      font: regular,
      color: dark,
    })
  }
  return doc.save()
}

/** A4 page with millimetre rulers along each edge and a 100 mm square. */
export async function buildAlignmentTestPdf(printerName: string, when = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${brand.name} alignment test`)
  doc.setCreator(brand.deskName)
  const page = doc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const dark = rgb(0.06, 0.09, 0.16)
  const mm = 72 / 25.4
  // Rulers 5 mm in from each edge, ticks every millimetre, numbers every 10 mm.
  for (let i = 0; i * mm <= width - 10 * mm; i++) {
    const x = 5 * mm + i * mm
    const len = i % 10 === 0 ? 4 * mm : i % 5 === 0 ? 2.5 * mm : 1.5 * mm
    page.drawLine({ start: { x, y: height - 5 * mm }, end: { x, y: height - 5 * mm - len }, thickness: 0.3, color: dark })
    page.drawLine({ start: { x, y: 5 * mm }, end: { x, y: 5 * mm + len }, thickness: 0.3, color: dark })
    if (i % 10 === 0 && i > 0) page.drawText(`${i}`, { x: x - 4, y: height - 5 * mm - 6.5 * mm, size: 6, font: regular, color: dark })
  }
  for (let i = 0; i * mm <= height - 10 * mm; i++) {
    const y = 5 * mm + i * mm
    const len = i % 10 === 0 ? 4 * mm : i % 5 === 0 ? 2.5 * mm : 1.5 * mm
    page.drawLine({ start: { x: 5 * mm, y }, end: { x: 5 * mm + len, y }, thickness: 0.3, color: dark })
    page.drawLine({ start: { x: width - 5 * mm, y }, end: { x: width - 5 * mm - len, y }, thickness: 0.3, color: dark })
  }
  const side = 100 * mm
  page.drawRectangle({ x: (width - side) / 2, y: (height - side) / 2, width: side, height: side, borderColor: dark, borderWidth: 0.75 })
  const label = 'This square should measure exactly 100 mm x 100 mm'
  page.drawText(label, { x: (width - regular.widthOfTextAtSize(label, 10)) / 2, y: (height - side) / 2 - 18, size: 10, font: regular, color: dark })
  page.drawText(`${brand.name} margins and scaling test`, { x: 25 * mm, y: height - 25 * mm, size: 16, font: bold, color: dark })
  page.drawText('Rulers start 5 mm from each edge. A missing ruler means the printer cannot print that close to the edge.', {
    x: 25 * mm,
    y: height - 33 * mm,
    size: 9,
    font: regular,
    color: dark,
  })
  page.drawText(`Printer: ${ascii(printerName || 'system default')}  |  ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
    x: 25 * mm,
    y: 20 * mm,
    size: 9,
    font: regular,
    color: dark,
  })
  return doc.save()
}

export function buildTestPdf(kind: TestKind, printerName: string, when = new Date()): Promise<Uint8Array> {
  if (kind === 'duplex') return buildDuplexTestPdf(printerName, when)
  if (kind === 'alignment') return buildAlignmentTestPdf(printerName, when)
  return buildTestPagePdf(printerName, when)
}
