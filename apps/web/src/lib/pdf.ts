// Turns what the customer picked (PDFs and/or photos) into ONE PDF, in the
// browser, so the server and the shop only ever deal with PDFs.
// Pure pdf-lib: runs in Node too, which is how tests/pdf.test.ts covers it.
import { PDFDocument } from 'pdf-lib'

export type SourceItem =
  | { kind: 'pdf'; name: string; bytes: Uint8Array }
  | { kind: 'jpg' | 'png'; name: string; bytes: Uint8Array }

export interface BuiltPdf {
  bytes: Uint8Array
  pageCount: number
  fileName: string
}

// A4 in PDF points.
const A4_W = 595.28
const A4_H = 841.89
const MARGIN = 24

export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  return doc.getPageCount()
}

export async function buildPdf(items: SourceItem[]): Promise<BuiltPdf> {
  if (items.length === 0) throw new Error('No files selected')

  // A single PDF is passed through untouched: never re-encode the customer's document.
  if (items.length === 1 && items[0].kind === 'pdf') {
    const only = items[0]
    return { bytes: only.bytes, pageCount: await countPdfPages(only.bytes), fileName: only.name }
  }

  const out = await PDFDocument.create()
  for (const item of items) {
    if (item.kind === 'pdf') {
      const src = await PDFDocument.load(item.bytes, { ignoreEncryption: true })
      const pages = await out.copyPages(src, src.getPageIndices())
      pages.forEach(p => out.addPage(p))
      continue
    }
    const img = item.kind === 'jpg' ? await out.embedJpg(item.bytes) : await out.embedPng(item.bytes)
    const landscape = img.width > img.height
    const pageW = landscape ? A4_H : A4_W
    const pageH = landscape ? A4_W : A4_H
    const scale = Math.min((pageW - 2 * MARGIN) / img.width, (pageH - 2 * MARGIN) / img.height)
    const w = img.width * scale
    const h = img.height * scale
    const page = out.addPage([pageW, pageH])
    page.drawImage(img, { x: (pageW - w) / 2, y: (pageH - h) / 2, width: w, height: h })
  }

  const bytes = await out.save()
  const first = items[0].name.replace(/\.[a-z0-9]+$/i, '')
  const fileName = items.length === 1 ? `${first}.pdf` : `${first} (+${items.length - 1}).pdf`
  return { bytes, pageCount: out.getPageCount(), fileName }
}
