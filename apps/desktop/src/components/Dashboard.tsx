import { useCallback, useEffect, useState } from 'react'
import { brand } from '@brand'
import JobCard from './JobCard'
import Logo from './Logo'
import PlanCard from './PlanCard'
import PreviewModal from './PreviewModal'
import PrintersPanel from './PrintersPanel'
import QrCard from './QrCard'
import ReportsPanel from './ReportsPanel'
import SettingsPanel from './SettingsPanel'
import { pricingFromShop } from '@rules'
import type { JobView } from '../lib/printFlow'
import { usageView } from '../lib/reports'
import { useBilling } from '../lib/useBilling'
import { useHeartbeat } from '../lib/useHeartbeat'
import { useJobQueue } from '../lib/useJobQueue'
import { printerFor, printerWarning, useLocalSettings } from '../lib/settings'
import { supabase, type Job, type Shop } from '../lib/supabase'

function chime() {
  try {
    const ctx = new AudioContext()
    const now = ctx.currentTime
    ;[880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, now + i * 0.18)
      gain.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.35)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now + i * 0.18)
      osc.stop(now + i * 0.18 + 0.4)
    })
    setTimeout(() => void ctx.close(), 1000)
  } catch {
    /* audio not available */
  }
}

const QUEUE_VIEWS: JobView[] = ['ready', 'retrySafe', 'printingHere', 'printingElsewhere']
const ATTENTION_VIEWS: JobView[] = ['needsAttention', 'waitingInQueue']
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString()

type Tab = 'queue' | 'attention' | 'done' | 'reports'

export default function Dashboard({ shop, onShopChange }: { shop: Shop; onShopChange: (s: Shop) => void }) {
  const [settings, updateSettings] = useLocalSettings()
  const [tab, setTab] = useState<Tab>('queue')
  const [toggleError, setToggleError] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const heartbeat = useHeartbeat(true)

  const onNewJob = useCallback(() => {
    if (settings.sound) chime()
    setAnnounce('New print job received.')
  }, [settings.sound])
  const q = useJobQueue(shop.id, settings, onNewJob)
  const [preview, setPreview] = useState<{ job: Job; ranges: string | null } | null>(null)
  // Refresh plan usage and reports whenever the job list changes.
  const jobsKey = q.jobs.length + q.jobs.filter(j => j.status === 'printed' || j.payment_status === 'paid').length
  const { billing, reload: reloadBilling } = useBilling(jobsKey)
  const usage = billing ? usageView(billing, new Date()) : null
  const pricing = pricingFromShop(shop)

  useEffect(() => {
    if (q.lastResult) setAnnounce(q.lastResult.text)
  }, [q.lastResult])

  const byView = (views: JobView[]) => q.jobs.filter(j => views.includes(q.views[j.id]))
  const queue = byView(QUEUE_VIEWS).reverse() // oldest first
  const attention = byView(ATTENTION_VIEWS).reverse()
  const today = q.jobs.filter(j => isToday(j.created_at))
  const completed = today.filter(j => q.views[j.id] === 'sent' || q.views[j.id] === 'confirmed')
  const failed = today.filter(j => q.views[j.id] === 'rejected')

  // Jump to "Needs attention" when something new lands there.
  const attentionCount = attention.length
  useEffect(() => {
    if (attentionCount > 0) setTab(t => (t === 'done' ? t : 'attention'))
  }, [attentionCount])

  async function toggleAccepting() {
    setToggleError(null)
    const { data, error } = await supabase.from('shops').update({ accepting_jobs: !shop.accepting_jobs }).eq('id', shop.id).select('*').single()
    if (error) setToggleError(error.message)
    else onShopChange(data as Shop)
  }

  const presence = {
    online: { tone: 'ok', text: 'Online', hint: 'Customers see your counter as open.' },
    reconnecting: { tone: 'warn', text: 'Reconnecting…', hint: 'Trying to reach the server. Customers may see you as closed.' },
    offline: { tone: 'error', text: 'Offline', hint: 'No connection. Customers see your counter as closed and new jobs will wait.' },
  }[heartbeat.presence]

  const renderJobs = (list: Job[], empty: { title: string; text: string }) =>
    list.length === 0 ? (
      <div className="empty">
        <p className="empty-title">{empty.title}</p>
        <p className="muted small">{empty.text}</p>
      </div>
    ) : (
      <div className="job-list">
        {list.map(job => (
          <JobCard
            key={job.id}
            job={job}
            view={q.views[job.id]}
            busy={q.busy.has(job.id)}
            message={q.messages[job.id]}
            printerName={printerFor(settings, job.color)}
            pricing={pricing}
            printerWarning={printerWarning(settings, job)}
            onSetPayment={pay => void q.setPayment(job, pay)}
            onPreview={ranges => setPreview({ job, ranges })}
            onPrint={o => void q.print(job, o)}
            onRetryUncertain={o => void q.retryUncertain(job, o)}
            onReprint={o => void q.reprint(job, o)}
            onConfirmPrinted={() => void q.confirmPrinted(job)}
            onReject={reason => void q.reject(job, reason)}
            onRequeue={() => void q.requeue(job)}
          />
        ))}
      </div>
    )

  const tabs: { id: Tab; label: string; count: number; tone?: string }[] = [
    { id: 'queue', label: 'Queue', count: queue.length },
    { id: 'attention', label: 'Needs attention', count: attention.length, tone: attention.length ? 'warn' : undefined },
    { id: 'done', label: 'Done today', count: completed.length + failed.length },
    { id: 'reports', label: 'Reports', count: -1 },
  ]

  return (
    <div className="dashboard">
      <div className="sr-only" aria-live="polite" role="status">
        {announce}
      </div>

      <header className="topbar">
        <div className="stack-xs">
          <div className="brand-line">
            <Logo size={20} />
            {brand.deskName}
          </div>
          <h1>{shop.name}</h1>
          <div className="row wrap">
            <span className={`pill ${presence.tone}`} title={presence.hint}>
              <span className={`dot ${presence.tone}`} aria-hidden="true" /> {presence.text}
            </span>
            <span className="muted small">
              {presence.hint}
              {heartbeat.lastOk && ` Last check-in ${heartbeat.lastOk.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`}
            </span>
          </div>
        </div>
        <div className="row">
          {billing && usage && (
            <span
              className={`pill ${usage.level === 'full' ? 'error' : usage.level === 'warn' ? 'warn' : 'info'}`}
              title={`${usage.left} jobs left this month`}
            >
              {billing.plan === 'pro' ? 'Pro' : 'Free'} · {billing.jobs_this_month}/{billing.monthly_limit.toLocaleString('en-IN')} jobs
            </span>
          )}
          <label className="switch">
            <input type="checkbox" role="switch" checked={shop.accepting_jobs} onChange={() => void toggleAccepting()} />
            <span>{shop.accepting_jobs ? 'Accepting uploads' : 'Uploads paused'}</span>
          </label>
          <button className="link-button" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </header>
      {toggleError && <div className="notice error">{toggleError}</div>}
      {!shop.accepting_jobs && <div className="notice warn">Uploads are paused: customers can see your page but cannot send jobs.</div>}

      <div className="layout">
        <main className="panel queue" aria-label="Print jobs">
          <div className="tabs" role="tablist">
            {tabs.map(t => (
              <button
                key={t.id}
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                className={tab === t.id ? 'active' : ''}
                onClick={() => setTab(t.id)}
              >
                {t.label} {t.count >= 0 && <span className={`count ${t.tone ?? ''}`}>{t.count}</span>}
              </button>
            ))}
            <span className="spacer" />
            {settings.autoPrint && <span className="pill info">Auto-print on</span>}
          </div>

          {q.error && <div className="notice error">Could not load jobs: {q.error}. Retrying automatically.</div>}

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {q.loading ? (
              <p className="muted">Loading jobs…</p>
            ) : tab === 'queue' ? (
              renderJobs(queue, { title: 'No jobs waiting', text: 'New uploads appear here within seconds.' })
            ) : tab === 'attention' ? (
              <>
                {attention.length > 0 && (
                  <p className="notice warn small">
                    These jobs may or may not have printed. Check the printer and its output tray, then confirm or print again. They will
                    never be printed again automatically.
                  </p>
                )}
                {renderJobs(attention, { title: 'Nothing needs attention', text: 'Jobs that may not have printed correctly show up here.' })}
              </>
            ) : tab === 'reports' ? (
              <ReportsPanel refreshKey={jobsKey} />
            ) : (
              <>
                <h2 className="list-title">Completed ({completed.length})</h2>
                {renderJobs(completed, { title: 'Nothing printed yet today', text: '' })}
                <h2 className="list-title">Rejected ({failed.length})</h2>
                {renderJobs(failed, { title: 'No rejected jobs today', text: '' })}
              </>
            )}
          </div>
        </main>

        <aside className="side">
          <PrintersPanel settings={settings} updateSettings={updateSettings} />
          <QrCard shop={shop} settings={settings} updateSettings={updateSettings} />
          <PlanCard billing={billing} reload={reloadBilling} />
          <SettingsPanel shop={shop} onShopChange={onShopChange} settings={settings} updateSettings={updateSettings} />
        </aside>
      </div>
      {preview && <PreviewModal job={preview.job} ranges={preview.ranges} onClose={() => setPreview(null)} />}
    </div>
  )
}
