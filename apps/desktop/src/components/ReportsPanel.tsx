import { useCallback, useEffect, useState } from 'react'
import { formatMoney } from '@rules'
import { addDays, fillDays, istDate, reportNotes, sumStats } from '../lib/reports'
import { supabase, type DailyStats } from '../lib/supabase'

type Range = 'today' | '7d' | '30d'
const DAYS: Record<Range, number> = { today: 1, '7d': 7, '30d': 30 }

/**
 * Daily figures. "Estimated" comes from the price list when each job arrived;
 * "Received" is only what the shop marked as paid. They are never added up.
 */
export default function ReportsPanel({ refreshKey }: { refreshKey: number }) {
  const [range, setRange] = useState<Range>('today')
  const [rows, setRows] = useState<DailyStats[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const to = istDate(new Date())
  const from = addDays(to, -(DAYS[range] - 1))

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('shop_daily_stats', { p_from: from, p_to: to })
    if (error) setError('Could not load the report. Check the connection.')
    else {
      setError(null)
      setRows(fillDays((data ?? []) as DailyStats[], from, to))
    }
  }, [from, to])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const t = rows ? sumStats(rows) : null

  return (
    <section aria-labelledby="reports-title" className="stack">
      <div className="row">
        <h2 id="reports-title" className="grow list-title" style={{ margin: 0 }}>
          Report
        </h2>
        <div className="segmented" role="radiogroup" aria-label="Period">
          {(['today', '7d', '30d'] as Range[]).map(r => (
            <button key={r} role="radio" aria-checked={range === r} className={range === r ? 'active' : ''} onClick={() => setRange(r)}>
              {r === 'today' ? 'Today' : r === '7d' ? '7 days' : '30 days'}
            </button>
          ))}
        </div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {!t ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <div className="stat-grid">
            <Stat label="Jobs received" value={t.jobs_received} />
            <Stat label="Printed" value={t.jobs_printed} />
            <Stat label="Rejected" value={t.jobs_rejected} />
            <Stat label="Pages printed" value={t.sides_printed} hint="printed sides, all copies" />
            <Stat label="Sheets used" value={t.sheets_printed} />
          </div>
          <div className="stat-grid money">
            <Stat label="Estimated charges" value={formatMoney(t.estimated_paise)} hint="from your price list, printed jobs" tone="est" />
            <Stat label="Payments received" value={formatMoney(t.confirmed_paise)} hint={`${t.paid_jobs} jobs marked paid by you`} tone="ok" />
            <Stat label="Not marked paid" value={formatMoney(t.outstanding_paise)} hint="estimate of printed, unpaid jobs" tone="warn" />
          </div>
          {reportNotes(t).map(n => (
            <p key={n} className="notice warn small">
              {n}
            </p>
          ))}
          {range !== 'today' && rows && (
            <div className="table-wrap">
              <table className="report-table">
                <caption className="sr-only">Daily figures</caption>
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    <th scope="col">Printed</th>
                    <th scope="col">Pages</th>
                    <th scope="col">Sheets</th>
                    <th scope="col">Estimated</th>
                    <th scope="col">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows].reverse().map(r => (
                    <tr key={r.day}>
                      <th scope="row">{new Date(`${r.day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</th>
                      <td>{r.jobs_printed}</td>
                      <td>{r.sides_printed}</td>
                      <td>{r.sheets_printed}</td>
                      <td>{formatMoney(Number(r.estimated_paise))}</td>
                      <td>{formatMoney(Number(r.confirmed_paise))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">
            Days follow India time and count jobs by the day they arrived. Pages and sheets use the customer&apos;s options
            (changes you make at print time are not included). Figures older than 30 days are kept as daily totals only.
          </p>
        </>
      )}
    </section>
  )
}

function Stat({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: string }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="muted small">{hint}</div>}
    </div>
  )
}
