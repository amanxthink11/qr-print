import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { buildPdf, countPdfPages } from '../apps/web/src/lib/pdf.ts'
import { isPdfMagic } from '../supabase/functions/_shared/jobRules.ts'

async function makePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([595.28, 841.89])
  return doc.save()
}

// 1x1 red PNG.
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='),
  c => c.charCodeAt(0),
)

describe('buildPdf', () => {
  it('passes a single PDF through byte-for-byte', async () => {
    const src = await makePdf(3)
    const out = await buildPdf([{ kind: 'pdf', name: 'notes.pdf', bytes: src }])
    expect(out.bytes).toBe(src)
    expect(out.pageCount).toBe(3)
    expect(out.fileName).toBe('notes.pdf')
  })

  it('merges PDFs and images into one PDF in order', async () => {
    const out = await buildPdf([
      { kind: 'pdf', name: 'a.pdf', bytes: await makePdf(2) },
      { kind: 'png', name: 'photo.png', bytes: PNG },
      { kind: 'pdf', name: 'b.pdf', bytes: await makePdf(1) },
    ])
    expect(out.pageCount).toBe(4)
    expect(await countPdfPages(out.bytes)).toBe(4)
    expect(isPdfMagic(out.bytes)).toBe(true)
    expect(out.fileName).toBe('a (+2).pdf')
  })

  it('turns a single photo into a one-page PDF named after it', async () => {
    const out = await buildPdf([{ kind: 'png', name: 'aadhaar-front.png', bytes: PNG }])
    expect(out.pageCount).toBe(1)
    expect(out.fileName).toBe('aadhaar-front.pdf')
  })

  it('refuses an empty selection', async () => {
    await expect(buildPdf([])).rejects.toThrow('No files selected')
  })
})
