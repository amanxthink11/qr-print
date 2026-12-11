import { useCallback, useState } from 'react'
import { brand } from '@brand'
import JobCard from './JobCard'
import Logo from './Logo'
import PlanCard from './PlanCard'
import QrCard from './QrCard'
import SettingsPanel from './SettingsPanel'
import { useHeartbeat } from '../lib/useHeartbeat'
import { useJobQueue } from '../lib/useJobQueue'
import { useLocalSettings } from '../lib/settings'
import { supabase, type Shop } from '../lib/supabase'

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

export default function Dashboard({ shop, onShopChange }: { shop: Shop; onShopChange: (s: Shop) => void }) {
  const [settings, updateSettings] = useLocalSettings()
  const [tab, setTab] = useState<'queue' | 'done'>('queue')
  const [toggleError, setToggleError] = useState<string | null>(null)
  const heartbeatOk = useHeartbeat(true)

  const onNewJob = useCallback(() => {
    if (settings.sound) chime()
  }, [settings.sound])
  const queue = useJobQueue(shop.id, settings, onNewJob)

  const open = queue.jobs.filter(j => j.status === 'pending' || j.status === 'printing')
  const done = queue.jobs.filter(j => j.status === 'printed' || j.status === 'rejected')
  const shown = tab === 'queue' ? [...open].reverse() : done // queue: oldest first

  async function toggleAccepting() {
    setToggleError(null)
    const { data, error } = await supabase
      .from('shops')
      .update({ accepting_jobs: !shop.accepting_jobs })
      .eq('id', shop.id)
      .select('*')
      .single()
    if (error) setToggleError(error.message)
    else onShopChange(data as Shop)
  }

  return (
    <div className="dashboard">
      <header className="topbar">
        <div>
          <div className="brand-line">
            <Logo size={20} />
            {brand.deskName}
          </div>
          <h1>{shop.name}</h1>
          <span className={`pill ${heartbeatOk ? 'ok' : 'warn'}`}>
            {heartbeatOk ? 'Online for customers' : 'Connection problem: customers may see you as offline'}
          </span>
        </div>
        <div className="row">
          <label className="switch">
            <input type="checkbox" checked={shop.accepting_jobs} onChange={() => void toggleAccepting()} />
            <span>{shop.accepting_jobs ? 'Accepting uploads' : 'Uploads paused'}</span>
          </label>
          <button className="link-button" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </header>
      {toggleError && <div className="notice error">{toggleError}</div>}

      <div className="layout">
        <main className="panel queue">
          <div className="tabs">
            <button className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>
              Queue <span className="count">{open.length}</span>
            </button>
            <button className={tab === 'done' ? 'active' : ''} onClick={() => setTab('done')}>
              Done today <span className="count">{done.length}</span>
            </button>
            <span className="spacer" />
            {settings.autoPrint && <span className="pill info">Auto-print on</span>}
          </div>

          {queue.error && <div className="notice error">Could not load jobs: {queue.error}</div>}
          {queue.loading ? (
            <p className="muted">Loading jobs…</p>
          ) : shown.length === 0 ? (
            <div className="empty">
              <p>{tab === 'queue' ? 'No jobs waiting.' : 'Nothing printed yet today.'}</p>
              {tab === 'queue' && <p className="muted small">New uploads appear here instantly.</p>}
            </div>
          ) : (
            <div className="job-list">
              {shown.map(job => (
                <JobCard
                  key={job.id}
                  job={job}
                  busy={queue.busy.has(job.id)}
                  error={queue.jobErrors[job.id]}
                  onPrint={() => void queue.print(job)}
                  onReject={reason => void queue.reject(job, reason)}
                  onRequeue={() => void queue.requeue(job)}
                />
              ))}
            </div>
          )}
        </main>

        <aside className="side">
          <PlanCard />
          <QrCard shop={shop} settings={settings} />
          <SettingsPanel shop={shop} onShopChange={onShopChange} settings={settings} updateSettings={updateSettings} />
        </aside>
      </div>
    </div>
  )
}
