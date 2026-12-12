import { useEffect, useRef, useState } from 'react'
import {
  cleanCustomerName,
  DEFAULT_OPTIONS,
  formatMoney,
  MAX_COPIES,
  MAX_PAGES,
  MAX_UPLOAD_BYTES,
  estimateCharge,
  PAPER_SIZES,
  pricingFromShop,
  resolvePageRanges,
  type PaperSize,
  type PrintOptions,
} from '@rules'
import { navigate } from '../lib/router'
import { getShop, submitPrintJob, type PublicShop } from '../lib/api'
import { ACCEPT, formatBytes, readFileAsItem } from '../lib/files'
import type { T } from '../lib/i18n'
import type { BuiltPdf, SourceItem } from '../lib/pdf'
import { jobLink, rememberJob, saveName, savedName } from '../lib/storage'

type Step = 'create' | 'upload' | 'verify'

export default function ShopUpload({ shopId, t }: { shopId: string; t: T }) {
  const [shop, setShop] = useState<PublicShop | null | undefined>(undefined)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState(savedName)
  const [items, setItems] = useState<SourceItem[]>([])
  const [built, setBuilt] = useState<BuiltPdf | null>(null)
  const [building, setBuilding] = useState(false)
  const [options, setOptions] = useState<PrintOptions>({ ...DEFAULT_OPTIONS })
  const [rangeMode, setRangeMode] = useState<'all' | 'some'>('all')
  const [rangeText, setRangeText] = useState('')
  const [step, setStep] = useState<Step | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // Shop card, refreshed every 30 s so "online" stays honest.
  useEffect(() => {
    let alive = true
    const load = () =>
      getShop(shopId)
        .then(s => alive && (setShop(s), setLoadError(null)))
        .catch(e => alive && setLoadError(e.message))
    load()
    const timer = setInterval(load, 30_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [shopId])

  // Rebuild the combined PDF whenever the file list changes.
  useEffect(() => {
    if (items.length === 0) {
      setBuilt(null)
      return
    }
    let alive = true
    setBuilding(true)
    setError(null)
    // pdf-lib is loaded only once the customer picks a file: keeps the first page light on phones.
    import('../lib/pdf')
      .then(({ buildPdf }) => buildPdf(items))
      .then(pdf => {
        if (!alive) return
        if (pdf.bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error(`Total size ${formatBytes(pdf.bytes.byteLength)} is over 25 MB`)
        if (pdf.pageCount > MAX_PAGES) throw new Error(`More than ${MAX_PAGES} pages`)
        setBuilt(pdf)
      })
      .catch(e => alive && (setBuilt(null), setError(e instanceof Error ? e.message : String(e))))
      .finally(() => alive && setBuilding(false))
    return () => {
      alive = false
    }
  }, [items])

  async function onPick(files: FileList | null) {
    if (!files || files.length === 0) return
    setError(null)
    try {
      const picked = await Promise.all(Array.from(files).map(readFileAsItem))
      setItems(prev => [...prev, ...picked])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!shop || !built) return
    const cleaned = cleanCustomerName(name)
    if (!cleaned.ok) {
      setError(cleaned.error)
      return
    }
    if (selection && !selection.ok) {
      setError(selection.error)
      return
    }
    setError(null)
    saveName(cleaned.value)
    try {
      const job = await submitPrintJob(
        {
          shopId,
          customerName: cleaned.value,
          fileName: built.fileName,
          pdf: built.bytes,
          options,
          pageRanges: selection?.ok ? selection.value.ranges : null,
        },
        setStep,
      )
      rememberJob({ jobId: job.jobId, token: job.statusToken, fileName: built.fileName, shopName: shop.name, createdAt: Date.now() })
      navigate(jobLink(job.jobId, job.statusToken))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setStep(null)
    }
  }

  if (loadError && shop === undefined) return <div className="notice error">{loadError}</div>
  if (shop === undefined) return <p className="muted">{t('loadingShop')}</p>
  if (shop === null) return <div className="notice error">{t('shopNotFound')}</div>

  const selection = built
    ? resolvePageRanges(rangeMode === 'some' ? rangeText : null, built.pageCount)
    : null
  const price =
    built && selection?.ok
      ? (estimateCharge({ ...options, pages: selection.value.count }, pricingFromShop(shop))?.total ?? null)
      : null
  const busy = step !== null
  const set = <K extends keyof PrintOptions>(k: K, v: PrintOptions[K]) => setOptions(o => ({ ...o, [k]: v }))

  return (
    <form className="stack" onSubmit={onSubmit}>
      <div className="shop-head">
        <h1>{shop.name}</h1>
        <span className={`pill ${shop.is_live ? 'ok' : 'warn'}`}>{shop.is_live ? t('online') : t('offline')}</span>
      </div>

      {!shop.accepting_jobs ? (
        <div className="notice warn">{t('notAccepting')}</div>
      ) : (
        <>
          <label className="field">
            <span>{t('yourName')}</span>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t('namePlaceholder')}
              maxLength={60}
              autoComplete="name"
              required
              disabled={busy}
            />
          </label>

          <div className="card">
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPT}
              multiple
              hidden
              onChange={e => onPick(e.target.files)}
            />
            {items.length === 0 ? (
              <button type="button" className="dropzone" onClick={() => fileInput.current?.click()} disabled={busy}>
                <strong>{t('chooseFiles')}</strong>
                <span className="muted small">{t('chooseHint')}</span>
              </button>
            ) : (
              <div className="stack-sm">
                <ul className="plain-list">
                  {items.map((it, i) => (
                    <li key={`${it.name}-${i}`} className="file-row">
                      <span className="file-name">{it.name}</span>
                      <span className="muted small">{formatBytes(it.bytes.byteLength)}</span>
                    </li>
                  ))}
                </ul>
                <div className="row">
                  <button type="button" className="secondary" onClick={() => fileInput.current?.click()} disabled={busy}>
                    {t('addMore')}
                  </button>
                  <button type="button" className="link-button" onClick={() => setItems([])} disabled={busy}>
                    {t('clear')}
                  </button>
                  <span className="spacer" />
                  {building ? (
                    <span className="muted small">{t('preparing')}</span>
                  ) : built ? (
                    <strong>
                      {built.pageCount} {built.pageCount === 1 ? t('page') : t('pages')}
                    </strong>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <div className="card options">
            <div className="option">
              <span>{t('copies')}</span>
              <div className="stepper">
                <button type="button" onClick={() => set('copies', Math.max(1, options.copies - 1))} disabled={busy} aria-label="-">
                  −
                </button>
                <output>{options.copies}</output>
                <button type="button" onClick={() => set('copies', Math.min(MAX_COPIES, options.copies + 1))} disabled={busy} aria-label="+">
                  +
                </button>
              </div>
            </div>

            <Segmented
              label={t('color')}
              value={options.color ? 'c' : 'bw'}
              onChange={v => set('color', v === 'c')}
              choices={[['bw', t('bw')], ['c', t('color')]]}
              disabled={busy}
            />
            <Segmented
              label={t('sides')}
              value={options.duplex ? 'd' : 's'}
              onChange={v => set('duplex', v === 'd')}
              choices={[['s', t('single')], ['d', t('double')]]}
              disabled={busy}
            />
            <Segmented
              label={t('orientation')}
              value={options.orientation}
              onChange={v => set('orientation', v as PrintOptions['orientation'])}
              choices={[['portrait', t('portrait')], ['landscape', t('landscape')]]}
              disabled={busy}
            />
            <label className="option">
              <span>{t('paper')}</span>
              <select value={options.paper} onChange={e => set('paper', e.target.value as PaperSize)} disabled={busy}>
                {PAPER_SIZES.map(p => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          </div>

          {built && built.pageCount > 1 && (
            <div className="card options">
              <Segmented
                label={t('pagesToPrint')}
                value={rangeMode}
                onChange={v => setRangeMode(v as 'all' | 'some')}
                choices={[['all', t('allPages')], ['some', t('someP')]]}
                disabled={busy}
              />
              {rangeMode === 'some' && (
                <label className="field">
                  <span className="sr-only">{t('pagesToPrint')}</span>
                  <input
                    value={rangeText}
                    onChange={e => setRangeText(e.target.value)}
                    placeholder={t('rangeHint')}
                    inputMode="numeric"
                    maxLength={100}
                    disabled={busy}
                    aria-invalid={selection ? !selection.ok : undefined}
                    aria-describedby="range-help"
                  />
                  <span id="range-help" className={`small ${selection && !selection.ok ? 'error-text' : 'muted'}`}>
                    {selection && !selection.ok
                      ? selection.error
                      : selection?.ok
                        ? `${t('printingPages')} ${selection.value.count} ${t('ofPages')} ${built.pageCount}`
                        : t('rangeHint')}
                  </span>
                </label>
              )}
            </div>
          )}

          {price !== null && (
            <div className="price-row">
              <span>{t('estimate')}</span>
              <strong>{formatMoney(price)}</strong>
            </div>
          )}
          {price !== null && <p className="muted small">{t('estimateNote')}</p>}

          {error && <div className="notice error">{error}</div>}

          <button type="submit" className="primary big" disabled={!built || building || busy || !name.trim() || (selection !== null && !selection.ok)}>
            {step === 'create' ? t('stepCreate') : step === 'upload' ? t('stepUpload') : step === 'verify' ? t('stepVerify') : t('send')}
          </button>
          <p className="muted small center">{t('privacy')}</p>
        </>
      )}
    </form>
  )
}

function Segmented(props: {
  label: string
  value: string
  onChange: (v: string) => void
  choices: [string, string][]
  disabled?: boolean
}) {
  return (
    <div className="option">
      <span>{props.label}</span>
      <div className="segmented" role="radiogroup" aria-label={props.label}>
        {props.choices.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={props.value === v}
            className={props.value === v ? 'active' : ''}
            onClick={() => props.onChange(v)}
            disabled={props.disabled}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
