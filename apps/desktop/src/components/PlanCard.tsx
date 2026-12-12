import { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { formatMoney, PLAN_LIMITS, PRO_PRICE_PAISE } from '@rules'
import { isTauri } from '../lib/printing'
import { usageView } from '../lib/reports'
import type { ShopBilling } from '../lib/supabase'
import { supabase } from '../lib/supabase'

async function functionError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context
  const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
  return payload?.error ?? 'Could not reach the payment service. Please try again.'
}

export default function PlanCard({ billing, reload }: { billing: ShopBilling | null; reload: () => Promise<ShopBilling | null> }) {
  const [busy, setBusy] = useState<'monthly' | 'yearly' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [waitingForPayment, setWaitingForPayment] = useState(false)

  // After opening checkout, check every 10 s for up to 10 minutes.
  useEffect(() => {
    if (!waitingForPayment) return
    let tries = 0
    const timer = setInterval(async () => {
      tries++
      const row = await reload()
      if (row?.plan === 'pro' || tries > 60) {
        setWaitingForPayment(false)
        if (row?.plan === 'pro') setMessage('Welcome to Pro! Thank you for your support.')
      }
    }, 10_000)
    return () => clearInterval(timer)
  }, [waitingForPayment, reload])

  async function upgrade(interval: 'monthly' | 'yearly') {
    setBusy(interval)
    setMessage(null)
    try {
      const { data, error } = await supabase.functions.invoke('create-subscription', { body: { interval } })
      if (error) throw new Error(await functionError(error))
      const url = (data as { url?: string })?.url
      if (!url) throw new Error('No checkout link received')
      if (isTauri()) await openUrl(url)
      else window.open(url, '_blank', 'noopener')
      setMessage('Checkout opened in your browser. Pro turns on automatically once payment succeeds.')
      setWaitingForPayment(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  if (!billing) return null
  const u = usageView(billing, new Date())
  const isPro = billing.plan === 'pro'
  const resets = new Date(`${u.resetsOn}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

  return (
    <section className="panel stack-sm" aria-labelledby="plan-title">
      <div className="row">
        <h2 id="plan-title" className="grow" style={{ margin: 0 }}>
          Plan
        </h2>
        <span className={`pill ${isPro ? 'ok' : 'info'}`}>{isPro ? 'Pro' : 'Free'}</span>
      </div>

      <div className="small">
        <strong>{billing.jobs_this_month.toLocaleString('en-IN')}</strong> of {billing.monthly_limit.toLocaleString('en-IN')} jobs used this
        month
      </div>
      <div
        className="meter"
        role="meter"
        aria-label="Jobs used this month"
        aria-valuemin={0}
        aria-valuemax={billing.monthly_limit}
        aria-valuenow={billing.jobs_this_month}
      >
        <div className={`meter-fill ${u.level === 'ok' ? '' : 'warn'}`} style={{ width: `${u.pct}%` }} />
      </div>
      <p className="muted small">
        {u.left.toLocaleString('en-IN')} left · resets on {resets} ({u.daysToReset} {u.daysToReset === 1 ? 'day' : 'days'})
      </p>
      {u.level === 'full' && (
        <p className="notice error small">
          Monthly limit reached: customers cannot upload until {resets}
          {isPro ? '.' : '. Upgrade to Pro for 10,000 jobs a month.'}
        </p>
      )}
      {u.level === 'warn' && <p className="notice warn small">You have used {u.pct}% of this month&apos;s jobs.</p>}

      {isPro ? (
        billing.plan_expires_at && (
          <p className={`small ${u.expiryDays !== null && u.expiryDays <= 3 ? 'bad' : 'muted'}`}>
            Paid until {new Date(billing.plan_expires_at).toLocaleDateString('en-IN')}
            {u.expiryDays !== null && u.expiryDays <= 7 ? ` (${u.expiryDays} days left; renews automatically unless cancelled)` : ''}
          </p>
        )
      ) : (
        <>
          <p className="muted small">
            Free: {PLAN_LIMITS.free} jobs a month. Pro: {PLAN_LIMITS.pro.toLocaleString('en-IN')} jobs a month, and customers can pay you
            directly over UPI, with no commission.
          </p>
          <div className="row wrap">
            <button className="primary" disabled={busy !== null} onClick={() => void upgrade('monthly')}>
              {busy === 'monthly' ? 'Opening…' : `${formatMoney(PRO_PRICE_PAISE.monthly)} / month`}
            </button>
            <button className="secondary" disabled={busy !== null} onClick={() => void upgrade('yearly')}>
              {busy === 'yearly' ? 'Opening…' : `${formatMoney(PRO_PRICE_PAISE.yearly)} / year`}
            </button>
          </div>
        </>
      )}
      {message && <p className="small">{message}</p>}
    </section>
  )
}
