import { useCallback, useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { formatMoney, PRO_PRICE_PAISE } from '@rules'
import { isTauri } from '../lib/printing'
import { supabase, type ShopBilling } from '../lib/supabase'

async function functionError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context
  const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
  return payload?.error ?? 'Could not reach the payment service. Please try again.'
}

export default function PlanCard() {
  const [billing, setBilling] = useState<ShopBilling | null>(null)
  const [busy, setBusy] = useState<'monthly' | 'yearly' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [waitingForPayment, setWaitingForPayment] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('my_shop_billing')
    const row = (data as ShopBilling[] | null)?.[0] ?? null
    setBilling(row)
    return row
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 5 * 60_000)
    return () => clearInterval(timer)
  }, [load])

  // After opening checkout, check every 10 s for up to 10 minutes.
  useEffect(() => {
    if (!waitingForPayment) return
    let tries = 0
    const timer = setInterval(async () => {
      tries++
      const row = await load()
      if (row?.plan === 'pro' || tries > 60) {
        setWaitingForPayment(false)
        if (row?.plan === 'pro') setMessage('Welcome to Pro! Thank you for your support.')
      }
    }, 10_000)
    return () => clearInterval(timer)
  }, [waitingForPayment, load])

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
  const pct = Math.min(100, Math.round((billing.jobs_this_month / billing.monthly_limit) * 100))
  const isPro = billing.plan === 'pro'

  return (
    <section className="panel stack-sm">
      <div className="row">
        <h2 className="grow" style={{ margin: 0 }}>Plan</h2>
        <span className={`pill ${isPro ? 'ok' : 'info'}`}>{isPro ? 'Pro' : 'Free'}</span>
      </div>

      <div className="small">
        {billing.jobs_this_month} / {billing.monthly_limit.toLocaleString('en-IN')} jobs this month
      </div>
      <div className="meter" aria-hidden="true">
        <div className={`meter-fill ${pct >= 90 ? 'warn' : ''}`} style={{ width: `${pct}%` }} />
      </div>

      {isPro ? (
        billing.plan_expires_at && (
          <p className="muted small">Paid until {new Date(billing.plan_expires_at).toLocaleDateString('en-IN')}</p>
        )
      ) : (
        <>
          <p className="muted small">
            Pro: 10,000 jobs a month, and customers can pay you directly over UPI, with no commission.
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
