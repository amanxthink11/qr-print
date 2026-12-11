import { useCallback, useEffect, useState } from 'react'
import { toFailure, STAGE_TEXT } from '../lib/printFlow'
import { backendStatus, listPrinters, printerDiagnostics, printPdf, type BackendStatus, type PrinterDiagnostics, type PrinterInfo } from '../lib/printing'
import type { LocalSettings } from '../lib/settings'
import { buildTestPagePdf } from '../lib/testPage'

interface Props {
  settings: LocalSettings
  updateSettings: (patch: Partial<LocalSettings>) => void
}

type Diag = { state: 'checking' } | { state: 'done'; d: PrinterDiagnostics } | { state: 'error'; message: string }

function DiagnosticChip({ diag }: { diag: Diag | undefined }) {
  if (!diag || diag.state === 'checking') return <span className="state-chip info">Checking…</span>
  if (diag.state === 'error') return <span className="state-chip warn">Status unknown</span>
  const d = diag.d
  if (!d.found) return <span className="state-chip error">Not found</span>
  if (!d.ready) return <span className="state-chip error">Problem</span>
  if (d.warnings.length) return <span className="state-chip warn">Ready, with warnings</span>
  return <span className="state-chip ok">Ready</span>
}

function PrinterRow({
  label,
  value,
  emptyLabel,
  printers,
  onChange,
  checkName,
}: {
  label: string
  value: string
  /** Printer actually used (e.g. colour falls back to the B&W printer). */
  checkName: string
  emptyLabel: string
  printers: PrinterInfo[]
  onChange: (v: string) => void
}) {
  const [diag, setDiag] = useState<Diag>()
  const [test, setTest] = useState<{ tone: string; text: string } | null>(null)
  const [testing, setTesting] = useState(false)

  const check = useCallback(() => {
    setDiag({ state: 'checking' })
    printerDiagnostics(checkName)
      .then(d => setDiag({ state: 'done', d }))
      .catch(e => setDiag({ state: 'error', message: e instanceof Error ? e.message : String(e) }))
  }, [checkName])

  useEffect(() => {
    check()
    const t = setInterval(check, 120_000)
    return () => clearInterval(t)
  }, [check])

  async function printTest() {
    setTesting(true)
    setTest({ tone: 'info', text: 'Sending a test page…' })
    try {
      const name = diag?.state === 'done' ? diag.d.name : checkName
      const pdf = await buildTestPagePdf(name)
      const out = await printPdf(pdf, {
        printer: checkName,
        copies: 1,
        color: true,
        duplex: false,
        paper: 'A4',
        orientation: 'portrait',
        jobName: 'PrintMonk test page',
      })
      setTest({ tone: out.stage === 'queued' ? 'warn' : 'ok', text: `${STAGE_TEXT[out.stage]}. ${out.detail} Check that the page came out.` })
    } catch (e) {
      const f = toFailure(e)
      setTest({ tone: f.kind === 'definite' ? 'error' : 'warn', text: f.message })
    } finally {
      setTesting(false)
      check()
    }
  }

  const d = diag?.state === 'done' ? diag.d : null
  const id = `printer-${label.replace(/\W+/g, '-').toLowerCase()}`

  return (
    <div className="printer-row">
      <div className="row">
        <label className="field grow" htmlFor={id}>
          <span>{label}</span>
        </label>
        <DiagnosticChip diag={diag} />
      </div>
      <select id={id} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{emptyLabel}</option>
        {printers.map(p => (
          <option key={p.name} value={p.name}>
            {p.name}
            {p.is_default ? ' (default)' : ''}
          </option>
        ))}
      </select>
      {d && (d.blocking.length > 0 || d.warnings.length > 0 || d.queueErrors.length > 0 || d.queueLength > 0) && (
        <ul className="diag-list" aria-label={`${label} status`}>
          {d.blocking.map(b => (
            <li key={b} className="bad">
              {b}
            </li>
          ))}
          {d.queueErrors.map(b => (
            <li key={b} className="bad">
              Queue: {b}
            </li>
          ))}
          {d.warnings.map(w => (
            <li key={w} className="warn">
              {w}
            </li>
          ))}
          {d.queueLength > 0 && <li className="muted">{d.queueLength} job(s) waiting in the Windows queue</li>}
        </ul>
      )}
      {diag?.state === 'error' && <p className="muted small">Could not read the printer status: {diag.message}</p>}
      <div className="row wrap">
        <button className="secondary small-btn" onClick={check}>
          Check now
        </button>
        <button className="secondary small-btn" onClick={() => void printTest()} disabled={testing}>
          {testing ? 'Printing test page…' : 'Print test page'}
        </button>
      </div>
      {test && (
        <p className={`job-msg ${test.tone}`} role="status">
          {test.text}
        </p>
      )}
    </div>
  )
}

export default function PrintersPanel({ settings, updateSettings }: Props) {
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [backend, setBackend] = useState<BackendStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    listPrinters().then(setPrinters).catch(e => setError(String(e)))
    backendStatus().then(setBackend).catch(() => {})
  }, [])
  useEffect(load, [load])

  return (
    <section className="panel stack" aria-labelledby="printers-title">
      <div className="row">
        <h2 id="printers-title" className="grow" style={{ margin: 0 }}>
          Printers
        </h2>
        <button className="link-button" onClick={load}>
          Refresh list
        </button>
      </div>
      {backend && !backend.ready && <div className="notice warn small">{backend.detail}</div>}
      {error && <div className="notice error small">{error}</div>}
      <PrinterRow
        label="Black & white printer"
        value={settings.bwPrinter}
        checkName={settings.bwPrinter}
        emptyLabel="System default printer"
        printers={printers}
        onChange={v => updateSettings({ bwPrinter: v })}
      />
      <PrinterRow
        label="Colour printer"
        value={settings.colorPrinter}
        checkName={settings.colorPrinter || settings.bwPrinter}
        emptyLabel="Same as black & white"
        printers={printers}
        onChange={v => updateSettings({ colorPrinter: v })}
      />
      <p className="muted small">
        "Ready" means Windows reports no problem. Some printers (especially USB and Wi-Fi models) cannot report jams or being
        switched off, so a test page is the only sure check.
      </p>
      {backend?.ready && <p className="muted small">Silent printing with {backend.backend}.</p>}
    </section>
  )
}
