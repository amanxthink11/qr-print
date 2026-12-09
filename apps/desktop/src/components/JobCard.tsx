import { useState } from 'react'
import { sheetsFor } from '@rules'
import type { Job } from '../lib/supabase'

interface Props {
  job: Job
  busy: boolean
  error?: string
  onPrint: () => void
  onReject: (reason: string) => void
  onRequeue: () => void
}

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function JobCard({ job, busy, error, onPrint, onReject, onRequeue }: Props) {
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const pages = job.page_count ?? 0

  return (
    <article className={`job ${job.status}`}>
      <div className="job-main">
        <div className="job-title">
          <strong>{job.customer_name}</strong>
          <span className="muted small">{timeAgo(job.created_at)}</span>
        </div>
        <div className="job-file" title={job.file_name}>{job.file_name}</div>
        <div className="tags">
          <span className="tag">{pages} {pages === 1 ? 'page' : 'pages'}</span>
          <span className="tag">{job.copies} {job.copies === 1 ? 'copy' : 'copies'}</span>
          <span className={`tag ${job.color ? 'tag-color' : ''}`}>{job.color ? 'Colour' : 'B&W'}</span>
          <span className="tag">{job.duplex ? 'Two-sided' : 'One-sided'}</span>
          <span className="tag">{job.paper}{job.orientation === 'landscape' ? ' landscape' : ''}</span>
          {pages > 0 && <span className="tag muted">{sheetsFor(pages, job)} sheets</span>}
        </div>
        {error && <div className="notice error small">{error}</div>}
        {job.status === 'rejected' && job.reject_reason && <div className="muted small">Reason: {job.reject_reason}</div>}
      </div>

      <div className="job-actions">
        {job.status === 'pending' && !rejecting && (
          <>
            <button className="primary" onClick={onPrint} disabled={busy}>
              {busy ? 'Printing…' : 'Print'}
            </button>
            <button className="secondary" onClick={() => setRejecting(true)} disabled={busy}>
              Reject
            </button>
          </>
        )}
        {job.status === 'pending' && rejecting && (
          <form
            className="reject-form"
            onSubmit={e => {
              e.preventDefault()
              onReject(reason.trim())
              setRejecting(false)
            }}
          >
            <input autoFocus placeholder="Reason (optional, shown to customer)" value={reason} onChange={e => setReason(e.target.value)} maxLength={200} />
            <button className="danger">Reject</button>
            <button type="button" className="link-button" onClick={() => setRejecting(false)}>
              Cancel
            </button>
          </form>
        )}
        {job.status === 'printing' && (
          busy ? <span className="status-text">Printing…</span> : (
            <button className="secondary" onClick={onRequeue} title="Use this if the app closed while printing">
              Back to queue
            </button>
          )
        )}
        {job.status === 'printed' && <span className="status-text ok">Printed</span>}
        {job.status === 'rejected' && <span className="status-text bad">Rejected</span>}
      </div>
    </article>
  )
}
