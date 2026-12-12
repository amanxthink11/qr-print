import { useEffect, useState } from 'react'
import { formatMoney, priceFor, TERMINAL_STATUSES, upiPayLink } from '@rules'
import { navigate } from '../lib/router'
import { claimPayment, getJobStatus, type PublicJob } from '../lib/api'
import { paymentUi } from '../lib/payment'
import type { T, TKey } from '../lib/i18n'

export default function JobStatusPage({ jobId, token, t }: { jobId: string; token: string; t: T }) {
  const [job, setJob] = useState<PublicJob | null | undefined>(undefined)
  const [claiming, setClaiming] = useState(false)
  const [claimError, setClaimError] = useState<string | null>(null)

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
        // Stop when finished; a printed-but-unpaid job keeps polling slowly for the
        // shop's confirmation (not on a database without payment states).
        if (!j || (TERMINAL_STATUSES.includes(j.status) && (j.payment_status !== 'unpaid' && j.payment_status !== 'unverified' || j.status !== 'printed'))) return
        // Printed but not paid: keep checking slowly for the shop's payment confirmation.
        if (alive) timer = setTimeout(poll, TERMINAL_STATUSES.includes(j.status) ? 15000 : 4000)
        return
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

  // The estimate frozen at upload; older jobs fall back to the simple formula.
  const pagesPrinted = job.selected_pages ?? job.page_count
  const price =
    job.estimated_paise ??
    (pagesPrinted !== null ? priceFor(pagesPrinted, job, { bw: job.price_bw_paise, color: job.price_color_paise }) : null)

  async function reportPaid() {
    setClaiming(true)
    setClaimError(null)
    try {
      const s = await claimPayment(jobId, token)
      if (s) setJob(j => (j ? { ...j, payment_status: s } : j))
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : String(e))
    } finally {
      setClaiming(false)
    }
  }
  let payLink: string | null = null
  if (job.upi_vpa && price !== null && price > 0) {
    try {
      payLink = upiPayLink({
        vpa: job.upi_vpa,
        name: job.upi_name ?? job.shop_name,
        amountPaise: price,
        note: `Print ${jobId.slice(0, 8)}`,
      })
    } catch {
      payLink = null
    }
  }

  const pay = paymentUi(job, price !== null, payLink !== null)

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
              <dd>
                {job.page_ranges ? `${job.page_ranges} (${job.selected_pages} ${t('ofPages')} ${job.page_count})` : job.page_count}
              </dd>
            </>
          )}
          <dt>{t('copies')}</dt>
          <dd>{job.copies}</dd>
          <dt>{t('paper')}</dt>
          <dd>
            {job.paper} · {job.color ? t('color') : t('bw')} · {job.duplex ? t('double') : t('single')}
          </dd>
          {price !== null && (
            <>
              <dt>{t('amount')}</dt>
              <dd>
                <strong>{formatMoney(price)}</strong>
                <div className="muted small">{t('estimateNote')}</div>
              </dd>
            </>
          )}
        </dl>
      </div>

      {pay.showStatus && (
        <div className={`card payment-card pay-${pay.state}`} aria-live="polite">
          <div className="row">
            <strong className="grow">{t('paymentTitle')}</strong>
            <span className={`pill ${pay.state === 'paid' ? 'ok' : pay.state === 'unverified' ? 'warn' : 'info'}`}>
              {t(`payment_${pay.state}` as TKey)}
            </span>
          </div>
          {pay.state === 'unpaid' && !payLink && <p className="muted small">{t('payAtCounter')}</p>}
          {claimError && <p className="small error-text">{claimError}</p>}
        </div>
      )}

      {payLink && pay.showPayLink && (
        <div className="stack-sm">
          {/* Opening the UPI app is NOT a payment: the status changes only when the
              customer reports it (unverified) and the shop confirms it (paid). */}
          <a className="primary big pay-button" href={payLink}>
            {t('payUpi')} {formatMoney(price!)}
          </a>
          <p className="muted small center">
            {t('payDirect')} {job.upi_name}. {t('payShow')}
          </p>
          {pay.showClaim && (
            <button type="button" className="secondary big" onClick={() => void reportPaid()} disabled={claiming}>
              {t('iPaid')}
            </button>
          )}
        </div>
      )}

      <button type="button" className="secondary big" onClick={() => navigate(`/s/${job.shop_id}`)}>
        {t('sendAnother')}
      </button>
    </section>
  )
}
