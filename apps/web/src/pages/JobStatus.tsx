import { useEffect, useState } from 'react'
import { TERMINAL_STATUSES } from '@rules'
import { navigate } from '../lib/router'
import { getJobStatus, type PublicJob } from '../lib/api'
import type { T, TKey } from '../lib/i18n'

export default function JobStatusPage({ jobId, token, t }: { jobId: string; token: string; t: T }) {
  const [job, setJob] = useState<PublicJob | null | undefined>(undefined)

  useEffect(() => {
    if (!token) {
      setJob(null)
      return
    }
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const j = await getJobStatus(jobId, token)
        if (!alive) return
        setJob(j)
        if (j && TERMINAL_STATUSES.includes(j.status)) return
      } catch {
        // Keep the last known status on a network blip.
      }
      if (alive) timer = setTimeout(poll, 4000)
    }
    poll()
    // Phones pause background tabs: refresh as soon as the page is visible again.
    const onVisible = () => document.visibilityState === 'visible' && poll()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [jobId, token])

  if (job === undefined) return <p className="muted">…</p>
  if (job === null) return <div className="notice error">{t('jobNotFound')}</div>

  const tone =
    job.status === 'printed' ? 'ok' : job.status === 'rejected' || job.status === 'expired' ? 'error' : 'info'

  return (
    <section className="stack">
      <h1>{t('statusTitle')}</h1>
      <div className={`status-card ${tone}`}>
        <div className="status-label">{t(`status_${job.status}` as TKey)}</div>
        {job.reject_reason && <div className="small">{job.reject_reason}</div>}
      </div>

      <div className="card">
        <dl className="details">
          <dt>Shop</dt>
          <dd>{job.shop_name}</dd>
          <dt>File</dt>
          <dd className="file-name">{job.file_name}</dd>
          {job.page_count !== null && (
            <>
              <dt>{t('pages')}</dt>
              <dd>{job.page_count}</dd>
            </>
          )}
          <dt>{t('copies')}</dt>
          <dd>{job.copies}</dd>
          <dt>{t('paper')}</dt>
          <dd>
            {job.paper} · {job.color ? t('color') : t('bw')} · {job.duplex ? t('double') : t('single')}
          </dd>
        </dl>
      </div>

      <button type="button" className="secondary big" onClick={() => navigate(`/s/${job.shop_id}`)}>
        {t('sendAnother')}
      </button>
    </section>
  )
}
