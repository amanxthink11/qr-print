import { useState } from 'react'
import { estimateCharge, formatMoney, MAX_COPIES, PAPER_SIZES, resolvePageRanges, sheetsFor, type PaperSize, type PricingConfig } from '@rules'
import PaymentBar from './PaymentBar'
import type { JobView } from '../lib/printFlow'
import type { JobMessage, PaymentUpdate, PrintOverrides } from '../lib/useJobQueue'
import type { Job } from '../lib/supabase'

interface Props {
  job: Job
  view: JobView
  busy: boolean
  message?: JobMessage
  printerName: string
  /** Current shop prices, for the live estimate when options are adjusted. */
  pricing?: PricingConfig
  /** e.g. "This printer is set as black & white only". */
  printerWarning?: string
  onPrint: (o: PrintOverrides) => void
  onRetryUncertain: (o: PrintOverrides) => void
  onReprint: (o: PrintOverrides) => void
  onConfirmPrinted: () => void
  onReject: (reason: string) => void
  onRequeue: () => void
  onSetPayment?: (p: PaymentUpdate) => void
  onPreview?: (pages: string | null) => void
}

function timeLabel(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

const VIEW_LABEL: Record<JobView, { text: string; tone: string }> = {
  ready: { text: 'Waiting', tone: 'info' },
  retrySafe: { text: 'Not printed: safe to retry', tone: 'error' },
  printingHere: { text: 'Printing…', tone: 'info' },
  printingElsewhere: { text: 'Being printed on another PC', tone: 'info' },
  needsAttention: { text: 'Check the printer', tone: 'warn' },
  waitingInQueue: { text: 'Waiting in printer queue', tone: 'warn' },
  sent: { text: 'Sent to printer', tone: 'ok' },
  confirmed: { text: 'Printed (confirmed)', tone: 'ok' },
  rejected: { text: 'Rejected', tone: 'error' },
  other: { text: '', tone: 'info' },
}

/** Inline confirmation instead of window.confirm (keeps keyboard focus in the app). */
function ConfirmBar({ text, confirmLabel, danger, onConfirm, onCancel }: { text: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="confirm-bar" role="alertdialog" aria-label={text}>
      <span>{text}</span>
      <div className="row">
        <button className={danger ? 'danger' : 'primary'} onClick={onConfirm} autoFocus>
          {confirmLabel}
        </button>
        <button className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export default function JobCard(p: Props) {
  const { job, view, busy, message } = p
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState<null | 'retry' | 'requeue' | 'force'>(null)
  const [o, setO] = useState<PrintOverrides>({})
  const [rangeText, setRangeText] = useState(job.page_ranges ?? '')
  const pages = job.page_count ?? 0
  const eff = {
    copies: o.copies ?? job.copies,
    color: o.color ?? job.color,
    duplex: o.duplex ?? job.duplex,
    paper: o.paper ?? job.paper,
    orientation: o.orientation ?? job.orientation,
  }
  // Page selection: the customer's, unless the shop changed it.
  const ranges = o.pages === undefined ? job.page_ranges : o.pages
  const selection = pages > 0 ? resolvePageRanges(ranges, pages) : null
  const selected = selection?.ok ? selection.value.count : (job.selected_pages ?? pages)
  const changed = Object.keys(o).some(k => k !== 'force' && o[k as keyof PrintOverrides] !== undefined)
  const liveEstimate = changed && p.pricing && selected > 0 ? estimateCharge({ ...eff, pages: selected }, p.pricing) : null

  function applyRange(text: string) {
    setRangeText(text)
    if (pages < 1) return
    const r = resolvePageRanges(text, pages)
    if (r.ok) setO(x => ({ ...x, pages: r.value.ranges }))
  }
  const rangeCheck = pages > 0 && rangeText.trim() ? resolvePageRanges(rangeText, pages) : null
  const rangeError = rangeCheck && !rangeCheck.ok ? rangeCheck.error : null
  const label = VIEW_LABEL[view]
  const canAdjust = view === 'ready' || view === 'retrySafe' || view === 'needsAttention' || view === 'sent' || view === 'confirmed'
  const isNotReady = message?.text.includes('Printer is not ready')

  return (
    <article className={`job view-${view}`} aria-busy={busy}>
      <header className="job-head">
        <div className="job-who">
          <strong>{job.customer_name}</strong>
          <span className="muted small">{timeLabel(job.created_at)}</span>
        </div>
        {label.text && <span className={`state-chip ${label.tone}`}>{label.text}</span>}
      </header>

      <div className="row">
        <div className="job-file grow" title={job.file_name}>
          {job.file_name}
        </div>
        {p.onPreview && pages > 0 && !job.file_deleted_at && (
          <button className="link-button" onClick={() => p.onPreview!(ranges ?? null)}>
            Preview
          </button>
        )}
      </div>
      <ul className="tags" aria-label="Print options">
        <li className="tag">
          {ranges ? `Pages ${ranges} (${selected} of ${pages})` : `${pages} ${pages === 1 ? 'page' : 'pages'}`}
        </li>
        <li className="tag">
          {eff.copies} {eff.copies === 1 ? 'copy' : 'copies'}
        </li>
        <li className={`tag ${eff.color ? 'tag-color' : ''}`}>{eff.color ? 'Colour' : 'B&W'}</li>
        <li className="tag">{eff.duplex ? 'Two-sided' : 'One-sided'}</li>
        <li className="tag">
          {eff.paper} {eff.orientation}
        </li>
        {selected > 0 && <li className="tag muted">{sheetsFor(selected, eff)} sheets</li>}
        {changed && <li className="tag tag-changed">Adjusted</li>}
        {liveEstimate && <li className="tag tag-changed">New estimate {formatMoney(liveEstimate.total)}</li>}
      </ul>
      {p.printerWarning && <div className="job-msg warn">{p.printerWarning}</div>}

      {canAdjust && !busy && (
        <details className="adjust">
          <summary>Adjust print options</summary>
          <div className="adjust-grid">
            <label>
              Copies
              <input
                type="number"
                min={1}
                max={MAX_COPIES}
                value={eff.copies}
                onChange={e => setO(x => ({ ...x, copies: Math.min(MAX_COPIES, Math.max(1, Number(e.target.value) || 1)) }))}
              />
            </label>
            <label>
              Colour
              <select value={eff.color ? 'c' : 'bw'} onChange={e => setO(x => ({ ...x, color: e.target.value === 'c' }))}>
                <option value="bw">Black & white</option>
                <option value="c">Colour</option>
              </select>
            </label>
            <label>
              Sides
              <select value={eff.duplex ? 'd' : 's'} onChange={e => setO(x => ({ ...x, duplex: e.target.value === 'd' }))}>
                <option value="s">One-sided</option>
                <option value="d">Two-sided</option>
              </select>
            </label>
            <label>
              Paper
              <select value={eff.paper} onChange={e => setO(x => ({ ...x, paper: e.target.value as PaperSize }))}>
                {PAPER_SIZES.map(s => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Orientation
              <select value={eff.orientation} onChange={e => setO(x => ({ ...x, orientation: e.target.value as Job['orientation'] }))}>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
            {pages > 1 && (
              <label>
                Pages (blank = all)
                <input
                  value={rangeText}
                  placeholder={`1-${pages}`}
                  onChange={e => (e.target.value.trim() ? applyRange(e.target.value) : (setRangeText(''), setO(x => ({ ...x, pages: null }))))}
                  aria-invalid={rangeError ? true : undefined}
                />
              </label>
            )}
          </div>
          {rangeError && <p className="small bad">{rangeError}</p>}
          <p className="muted small">Printer: {p.printerName || 'system default'}. Changes apply to this print only.</p>
          {changed && (
            <button className="link-button" onClick={() => (setO({}), setRangeText(job.page_ranges ?? ''))}>
              Reset to the customer's choice
            </button>
          )}
        </details>
      )}

      {p.onSetPayment && <PaymentBar job={job} onSet={p.onSetPayment} />}

      {message && (
        <div className={`job-msg ${message.tone}`} role={message.tone === 'error' || message.tone === 'warn' ? 'alert' : 'status'}>
          {message.text}
        </div>
      )}
      {job.status === 'rejected' && job.reject_reason && <div className="muted small">Reason: {job.reject_reason}</div>}

      {confirm === 'retry' && (
        <ConfirmBar
          text="This job may already have printed. Check the printer and its output tray first. Print it again?"
          confirmLabel="Yes, print again"
          danger
          onConfirm={() => {
            setConfirm(null)
            p.onRetryUncertain(o)
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'requeue' && (
        <ConfirmBar
          text="Put this job back in the queue? If another PC was printing it, it may have printed already."
          confirmLabel="Back to queue"
          onConfirm={() => {
            setConfirm(null)
            p.onRequeue()
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'force' && (
        <ConfirmBar
          text="The printer reported a problem. Print anyway? Only do this if you have checked the printer."
          confirmLabel="Print anyway"
          danger
          onConfirm={() => {
            setConfirm(null)
            p.onPrint({ ...o, force: true })
          }}
          onCancel={() => setConfirm(null)}
        />
      )}

      {rejecting ? (
        <form
          className="reject-form"
          onSubmit={e => {
            e.preventDefault()
            p.onReject(reason.trim())
            setRejecting(false)
          }}
        >
          <label className="sr-only" htmlFor={`reason-${job.id}`}>
            Reason for rejecting
          </label>
          <input
            id={`reason-${job.id}`}
            autoFocus
            placeholder="Reason (optional, shown to the customer)"
            value={reason}
            onChange={e => setReason(e.target.value)}
            maxLength={200}
          />
          <button className="danger">Reject</button>
          <button type="button" className="link-button" onClick={() => setRejecting(false)}>
            Cancel
          </button>
        </form>
      ) : (
        !confirm && (
          <div className="job-actions">
            {(view === 'ready' || view === 'retrySafe') && (
              <>
                <button className="primary" onClick={() => p.onPrint(o)} disabled={busy}>
                  {view === 'retrySafe' ? 'Try again' : 'Print'}
                </button>
                {view === 'retrySafe' && isNotReady && (
                  <button className="secondary" onClick={() => setConfirm('force')}>
                    Print anyway
                  </button>
                )}
                <button className="secondary" onClick={() => setRejecting(true)} disabled={busy}>
                  Reject
                </button>
              </>
            )}
            {view === 'printingHere' && (
              <span className="status-text" aria-live="polite">
                <span className="spinner" aria-hidden="true" /> Printing…
              </span>
            )}
            {(view === 'needsAttention' || view === 'waitingInQueue') && (
              <>
                <button className="primary" onClick={p.onConfirmPrinted}>
                  It printed: confirm
                </button>
                <button className="secondary" onClick={() => setConfirm('retry')}>
                  Print again…
                </button>
                {job.status !== 'printed' && (
                  <button className="secondary" onClick={() => setRejecting(true)}>
                    Reject
                  </button>
                )}
              </>
            )}
            {view === 'printingElsewhere' && (
              <button className="secondary" onClick={() => setConfirm('requeue')}>
                Back to queue…
              </button>
            )}
            {view === 'sent' && (
              <>
                <button className="primary" onClick={p.onConfirmPrinted}>
                  Confirm printed
                </button>
                <button className="secondary" onClick={() => p.onReprint(o)} title="Available for about 10 minutes after printing">
                  Reprint
                </button>
              </>
            )}
            {view === 'confirmed' && <span className="status-text ok">Done</span>}
            {view === 'rejected' && <span className="status-text bad">Rejected</span>}
          </div>
        )
      )}
    </article>
  )
}
