// Structural checks on untrusted uploaded PDFs, before pdf-lib parses them
// and long before a shop's printer sees them. Pure TypeScript (no imports
// beyond jobRules), shared by submit-job and the tests.
//
// What we reject:
//  * no %PDF-x.y header in the first 1 KB (spec limit), or HTML/SVG/script
//    before it (polyglot files that browsers might render as a web page)
//  * no %%EOF near the end: truncated or partial upload
//  * /Launch actions: can ask a viewer to run programs; never needed to print
//  * outside the size limit
// What we only flag (logged, still allowed): JavaScript, embedded files,
// encryption. SumatraPDF does not run PDF JavaScript, and many legitimate
// forms and bank statements contain these.
import { MAX_PAGES, MAX_UPLOAD_BYTES } from './jobRules.ts'

export interface PdfScan {
  ok: boolean
  error?: string
  version?: string
  flags: { javascript: boolean; embeddedFiles: boolean; encrypted: boolean }
}

const HEADER_WINDOW = 1024
const EOF_WINDOW = 2048
// Max page side: 200 inches (PDF spec implementation limit) = 14 400 pt.
const MAX_SIDE_PT = 14400
const MIN_SIDE_PT = 1

function latin1(bytes: Uint8Array, start: number, end: number): string {
  let s = ''
  const stop = Math.min(end, bytes.length)
  for (let i = Math.max(0, start); i < stop; i += 8192) {
    s += String.fromCharCode(...bytes.subarray(i, Math.min(i + 8192, stop)))
  }
  return s
}

export function scanPdf(bytes: Uint8Array): PdfScan {
  const flags = { javascript: false, embeddedFiles: false, encrypted: false }
  const fail = (error: string): PdfScan => ({ ok: false, error, flags })

  if (bytes.length === 0) return fail('The file is empty')
  if (bytes.length > MAX_UPLOAD_BYTES) return fail('File is too large')

  const head = latin1(bytes, 0, HEADER_WINDOW + 16)
  const m = /%PDF-([12]\.\d)/.exec(head)
  if (!m || m.index > HEADER_WINDOW) return fail('File is not a valid PDF')
  if (/[<]/.test(head.slice(0, m.index))) return fail('File is not a valid PDF')

  const tail = latin1(bytes, bytes.length - EOF_WINDOW, bytes.length)
  if (!tail.includes('%%EOF')) return fail('The PDF is incomplete. Please upload it again.')

  // Name tokens are delimited, so "/Launch" must not be followed by a regular
  // name character (e.g. "/LaunchUrl" would be a different name).
  const body = latin1(bytes, 0, bytes.length)
  if (/\/Launch(?![A-Za-z0-9#_.-])/.test(body)) return fail('PDF contains actions that are not allowed (Launch)')
  flags.javascript = /\/(JavaScript|JS)(?![A-Za-z0-9#_.-])/.test(body)
  flags.embeddedFiles = /\/EmbeddedFiles?(?![A-Za-z0-9#_.-])/.test(body)
  flags.encrypted = /\/Encrypt(?![A-Za-z0-9#_.-])/.test(body)

  return { ok: true, version: m[1], flags }
}

export interface PageSize {
  width: number
  height: number
}

/** Checks the page tree pdf-lib produced. */
export function checkPages(sizes: PageSize[]): { ok: true } | { ok: false; error: string } {
  if (sizes.length < 1) return { ok: false, error: 'PDF has no pages' }
  if (sizes.length > MAX_PAGES) return { ok: false, error: `PDF has more than ${MAX_PAGES} pages` }
  for (const s of sizes) {
    const sides = [Math.abs(s.width), Math.abs(s.height)]
    if (sides.some(v => !Number.isFinite(v) || v < MIN_SIDE_PT || v > MAX_SIDE_PT)) {
      return { ok: false, error: 'PDF has a page with an invalid size' }
    }
  }
  return { ok: true }
}
