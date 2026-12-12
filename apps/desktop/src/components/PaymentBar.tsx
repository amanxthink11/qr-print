import { useState } from 'react'
import { formatMoney, MAX_PRICE_PAISE, PAYMENT_METHODS, type PaymentMethod } from '@rules'
import type { PaymentUpdate } from '../lib/useJobQueue'
import type { Job } from '../lib/supabase'

const METHOD_LABEL: Record<PaymentMethod, string> = { upi: 'UPI', cash: 'Cash', other: 'Other' }

/**
 * Payment state of one job. Only the shop can mark a job paid, after
 * checking it really received the money (UPI app / cash in hand). A customer
 * tapping "I have paid" only makes it "unverified".
 */
export default function PaymentBar({ job, onSet }: { job: Job; onSet: (p: PaymentUpdate) => void }) {
  const [editing, setEditing] = useState(false)
  const [method, setMethod] = useState<PaymentMethod>('upi')
  const [amount, setAmount] = useState(job.estimated_paise !== null ? String(job.estimated_paise / 100) : '')
  const [error, setError] = useState<string | null>(null)

  // Database without payment states yet (deploy order): show nothing rather than broken buttons.
  if (job.payment_status === undefined || job.payment_status === null) return null
  if (job.status === 'uploading') return null
  if ((job.status === 'rejected' || job.status === 'expired') && job.payment_status === 'unpaid') return null

  const chip =
    job.payment_status === 'paid'
      ? { tone: 'ok', text: `Paid ${formatMoney(job.payment_amount_paise ?? 0)} · ${METHOD_LABEL[job.payment_method ?? 'other']}` }
      : job.payment_status === 'unverified'
        ? { tone: 'warn', text: 'Customer says paid: check your UPI app' }
        : { tone: 'info', text: 'Not paid' }

  function save(e: React.FormEvent) {
    e.preventDefault()
    const paise = Math.round(Number(amount.trim()) * 100)
    if (!amount.trim() || !Number.isFinite(paise) || paise < 0 || paise > MAX_PRICE_PAISE * 100) {
      setError('Enter the amount you received')
      return
    }
    setError(null)
    setEditing(false)
    onSet({ status: 'paid', method, amountPaise: paise })
  }

  return (
    <div className={`payment-bar pay-${job.payment_status}`}>
      <div className="row wrap">
        <span className={`state-chip ${chip.tone}`}>{chip.text}</span>
        {job.estimated_paise !== null && job.payment_status !== 'paid' && (
          <span className="muted small">Estimate {formatMoney(job.estimated_paise)}</span>
        )}
        <span className="spacer" />
        {job.payment_status !== 'paid' && !editing && (
          <button className="secondary small-btn" onClick={() => setEditing(true)}>
            Mark paid…
          </button>
        )}
        {job.payment_status === 'unverified' && !editing && (
          <button className="link-button" onClick={() => onSet({ status: 'unpaid' })}>
            Not received
          </button>
        )}
        {job.payment_status === 'paid' && (
          <button className="link-button" onClick={() => onSet({ status: 'unpaid' })}>
            Undo
          </button>
        )}
      </div>
      {editing && (
        <form className="pay-form" onSubmit={save} aria-label="Record payment">
          <label>
            Method
            <select value={method} onChange={e => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map(m => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount received (₹)
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} autoFocus />
          </label>
          <div className="row">
            <button className="primary small-btn">Save payment</button>
            <button type="button" className="link-button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          <p className="muted small">Only mark paid after you see the money in your UPI app or in hand.</p>
          {error && (
            <p className="small bad" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
