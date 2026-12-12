// Synthetic test document for real-printer checks (never customer files).
// Usage: node tests/hardware/make-fixture.mjs <out.pdf>
// 3 A4 portrait pages. Each says PAGE n OF 3 in large text, has a "TOP"
// arrow and a red block, so a printout shows: which page(s) printed, the
// orientation, and whether colour came out as grey (B&W mode).
import { writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const out = process.argv[2]
if (!out) throw new Error('usage: make-fixture.mjs <out.pdf>')
const doc = await PDFDocument.create()
doc.setTitle('PrintMonk hardware test (synthetic)')
const bold = await doc.embedFont(StandardFonts.HelveticaBold)
const regular = await doc.embedFont(StandardFonts.Helvetica)
for (let n = 1; n <= 3; n++) {
  const page = doc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()
  const label = `PAGE ${n} OF 3`
  page.drawText(label, { x: (width - bold.widthOfTextAtSize(label, 64)) / 2, y: height / 2, size: 64, font: bold })
  page.drawLine({ start: { x: width / 2, y: height - 300 }, end: { x: width / 2, y: height - 140 }, thickness: 6 })
  page.drawLine({ start: { x: width / 2 - 30, y: height - 170 }, end: { x: width / 2, y: height - 140 }, thickness: 6 })
  page.drawLine({ start: { x: width / 2 + 30, y: height - 170 }, end: { x: width / 2, y: height - 140 }, thickness: 6 })
  page.drawText('TOP', { x: width / 2 - 14, y: height - 120, size: 16, font: bold })
  page.drawRectangle({ x: 60, y: 120, width: 120, height: 60, color: rgb(0.9, 0.1, 0.1) })
  page.drawText('red block: grey on a B&W print', { x: 190, y: 145, size: 12, font: regular })
  page.drawText('PrintMonk hardware test - synthetic document, no customer data', { x: 60, y: 60, size: 10, font: regular })
}
writeFileSync(out, await doc.save())
console.log(`wrote ${out}`)
