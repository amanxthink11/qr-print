import { useEffect, useState } from 'react'
import { pricingFromShop } from '@rules'
import { buildPosterPdf, MAX_LOGO_BYTES, normalizePoster, POSTER_ACCENTS, posterCopy, priceLines, qrDataUrl, type PosterOptions } from '../lib/poster'
import { STAGE_TEXT, toFailure } from '../lib/printFlow'
import { printPdf } from '../lib/printing'
import { printerFor, type LocalSettings } from '../lib/settings'
import { shopUrl, type Shop } from '../lib/supabase'

interface Props {
  shop: Shop
  settings: LocalSettings
  updateSettings: (patch: Partial<LocalSettings>) => void
}

export default function QrCard({ shop, settings, updateSettings }: Props) {
  const url = shopUrl(shop.id)
  const [qr, setQr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [customizing, setCustomizing] = useState(false)
  const poster = normalizePoster(settings.poster)
  const pricing = pricingFromShop(shop)
  const upiEnabled = shop.plan === 'pro' && !!shop.upi_vpa
  const setPoster = (patch: Partial<PosterOptions>) => updateSettings({ poster: normalizePoster({ ...poster, ...patch }) })

  useEffect(() => {
    void qrDataUrl(url).then(setQr)
  }, [url])

  async function printPoster() {
    setMsg('Printing poster…')
    try {
      const pdf = await buildPosterPdf(shop.name, url, poster, { pricing, upiEnabled })
      const out = await printPdf(pdf, {
        printer: printerFor(settings, true),
        copies: 1,
        color: true,
        duplex: false,
        paper: 'A4',
        // "A5" = two counter cards on one landscape A4 sheet.
        orientation: poster.paper === 'A5' ? 'landscape' : 'portrait',
        jobName: 'QR poster',
      })
      setMsg(`Poster: ${STAGE_TEXT[out.stage].toLowerCase()}. Check that it came out.`)
    } catch (e) {
      setMsg(toFailure(e).message)
    }
  }

  function onLogo(file: File | undefined) {
    if (!file) return
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setMsg('Logo must be a PNG or JPG image.')
    if (file.size > MAX_LOGO_BYTES) return setMsg('Logo must be smaller than 300 KB.')
    const reader = new FileReader()
    reader.onload = () => setPoster({ logoDataUrl: String(reader.result) })
    reader.readAsDataURL(file)
  }

  const copy = posterCopy(shop.name, url, poster)
  const prices = poster.showPrices ? priceLines(pricing) : []

  return (
    <section className="panel qr-card" aria-labelledby="qr-title">
      <h2 id="qr-title">Your QR code</h2>

      {/* On-screen preview of the poster layout (the PDF uses the same options). */}
      <div className="poster-preview" style={{ ['--accent' as string]: poster.accent }} aria-label="Poster preview">
        <div className="poster-band">{copy.heading}</div>
        {poster.logoDataUrl && <img src={poster.logoDataUrl} alt="" className="poster-logo" />}
        <div className="poster-name">{copy.shopName}</div>
        {qr ? <img src={qr} alt={`QR code for ${url}`} className="qr" /> : <div className="qr placeholder" />}
        {copy.note && <div className="poster-note">{copy.note}</div>}
        {prices.length > 0 && <div className="poster-prices">{prices.join(' · ')}</div>}
        {poster.showUpi && upiEnabled && <div className="poster-upi">Pay by UPI or cash at the counter</div>}
      </div>

      <code className="url">{url}</code>
      <div className="row wrap">
        <button className="secondary" onClick={() => void navigator.clipboard.writeText(url).then(() => setMsg('Link copied.'))}>
          Copy link
        </button>
        <button className="secondary" onClick={() => void printPoster()}>
          Print poster
        </button>
        <button className="link-button" aria-expanded={customizing} onClick={() => setCustomizing(c => !c)}>
          {customizing ? 'Done' : 'Customise'}
        </button>
      </div>

      {customizing && (
        <div className="stack-sm poster-form">
          <label className="field">
            <span>Headline</span>
            <input value={poster.headline} maxLength={30} onChange={e => setPoster({ headline: e.target.value })} />
          </label>
          <label className="field">
            <span>Line under the QR code</span>
            <input value={poster.subline} maxLength={70} onChange={e => setPoster({ subline: e.target.value })} />
          </label>
          <fieldset className="swatches">
            <legend className="small">Colour</legend>
            {POSTER_ACCENTS.map(c => (
              <button
                key={c}
                type="button"
                className={`swatch ${poster.accent === c ? 'active' : ''}`}
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                aria-pressed={poster.accent === c}
                onClick={() => setPoster({ accent: c })}
              />
            ))}
          </fieldset>
          <label className="field">
            <span>Size</span>
            <select value={poster.paper} onChange={e => setPoster({ paper: e.target.value as 'A4' | 'A5' })}>
              <option value="A4">A4 poster (wall)</option>
              <option value="A5">Two A5 counter cards on one A4 sheet</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={poster.showPrices} onChange={e => setPoster({ showPrices: e.target.checked })} />
            <span>Show my prices{priceLines(pricing).length === 0 ? ' (set prices in Shop settings first)' : ''}</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={poster.showUpi} onChange={e => setPoster({ showUpi: e.target.checked })} />
            <span>Mention UPI payments{upiEnabled ? '' : ' (needs Pro and a UPI ID)'}</span>
          </label>
          <label className="field">
            <span>Logo (PNG or JPG, under 300 KB)</span>
            <input type="file" accept="image/png,image/jpeg" onChange={e => onLogo(e.target.files?.[0])} />
          </label>
          {poster.logoDataUrl && (
            <button className="link-button left" onClick={() => setPoster({ logoDataUrl: null })}>
              Remove logo
            </button>
          )}
          <p className="muted small">
            The QR code always points to your shop page, so posters you already printed keep working. Hindi text is not yet
            supported on the printed poster.
          </p>
        </div>
      )}
      {msg && (
        <p className="muted small" role="status">
          {msg}
        </p>
      )}
    </section>
  )
}
