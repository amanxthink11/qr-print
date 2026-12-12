import { useEffect, useRef, useState } from 'react'
import { resolvePageRanges } from '@rules'
import { supabase, type Job } from '../lib/supabase'

const MAX_THUMBS = 12
const THUMB_WIDTH = 180

/** Expands closed ranges ("1-3,5") into page numbers, capped. */
export function pagesToShow(ranges: string | null, pageCount: number, cap = MAX_THUMBS): number[] {
  const sel = resolvePageRanges(ranges, pageCount)
  const spec = sel.ok && sel.value.ranges ? sel.value.ranges : `1-${pageCount}`
  const out: number[] = []
  for (const part of spec.split(',')) {
    const [a, b] = part.split('-').map(Number)
    for (let p = a; p <= (b || a) && out.length < cap; p++) out.push(p)
  }
  return out
}

/**
 * Thumbnails of the pages that will print. pdf.js is loaded only when a
 * preview is opened, and at most 12 small pages are rendered, so the queue
 * stays fast.
 */
export default function PreviewModal({ job, ranges, onClose }: { job: Job; ranges: string | null; onClose: () => void }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [thumbs, setThumbs] = useState<{ page: number; url: string }[]>([])
  const closeRef = useRef<HTMLButtonElement>(null)
  const pageCount = job.page_count ?? 0
  const pages = pagesToShow(ranges, pageCount)
  const selectedCount = (() => {
    const s = resolvePageRanges(ranges, pageCount)
    return s.ok ? s.value.count : pageCount
  })()

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    let alive = true
    let destroy: (() => void) | undefined
    ;(async () => {
      try {
        const { data, error } = await supabase.storage.from('jobs').download(job.storage_path)
        if (error || !data) throw new Error('The file is no longer available (it is deleted after printing).')
        const pdfjs = await import('pdfjs-dist')
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        const task = pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()) })
        destroy = () => void task.destroy()
        const doc = await task.promise
        const out: { page: number; url: string }[] = []
        for (const n of pages) {
          if (!alive) return
          const page = await doc.getPage(n)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width })
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          await page.render({ canvas, viewport }).promise
          out.push({ page: n, url: canvas.toDataURL('image/png') })
          page.cleanup()
          if (alive) setThumbs([...out])
        }
        if (alive) setStatus('ready')
      } catch (e) {
        if (alive) {
          setError(e instanceof Error ? e.message : String(e))
          setStatus('error')
        }
      }
    })()
    return () => {
      alive = false
      destroy?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.storage_path, ranges])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="preview-title" onClick={e => e.stopPropagation()}>
        <div className="row">
          <h2 id="preview-title" className="grow" style={{ margin: 0 }}>
            Preview: {job.file_name}
          </h2>
          <button ref={closeRef} className="secondary small-btn" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="muted small">
          {selectedCount} of {pageCount} pages will print
          {selectedCount > pages.length ? ` (showing the first ${pages.length})` : ''}.
        </p>
        {status === 'error' && <div className="notice error">{error}</div>}
        <div className="thumbs" aria-busy={status === 'loading'}>
          {thumbs.map(t => (
            <figure key={t.page} className="thumb">
              <img src={t.url} alt={`Page ${t.page}`} width={THUMB_WIDTH} />
              <figcaption className="small muted">Page {t.page}</figcaption>
            </figure>
          ))}
          {status === 'loading' && <p className="muted">Loading pages…</p>}
        </div>
      </div>
    </div>
  )
}
