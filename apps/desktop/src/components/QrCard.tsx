import { useEffect, useState } from 'react'
import { buildPosterPdf, qrDataUrl } from '../lib/poster'
import { STAGE_TEXT, toFailure } from '../lib/printFlow'
import { printPdf } from '../lib/printing'
import { printerFor, type LocalSettings } from '../lib/settings'
import { shopUrl, type Shop } from '../lib/supabase'

export default function QrCard({ shop, settings }: { shop: Shop; settings: LocalSettings }) {
  const url = shopUrl(shop.id)
  const [qr, setQr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    void qrDataUrl(url).then(setQr)
  }, [url])

  async function printPoster() {
    setMsg('Printing poster…')
    try {
      const pdf = await buildPosterPdf(shop.name, url)
      const out = await printPdf(pdf, {
        printer: printerFor(settings, false),
        copies: 1,
        color: false,
        duplex: false,
        paper: 'A4',
        orientation: 'portrait',
        jobName: 'QR poster',
      })
      setMsg(`Poster: ${STAGE_TEXT[out.stage].toLowerCase()}. Check that it came out.`)
    } catch (e) {
      setMsg(toFailure(e).message)
    }
  }

  return (
    <section className="panel qr-card">
      <h2>Your QR code</h2>
      {qr ? <img src={qr} alt={`QR code for ${url}`} className="qr" /> : <div className="qr placeholder" />}
      <code className="url">{url}</code>
      <div className="row wrap">
        <button className="secondary" onClick={() => void navigator.clipboard.writeText(url).then(() => setMsg('Link copied.'))}>
          Copy link
        </button>
        <button className="secondary" onClick={() => void printPoster()}>
          Print poster
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </section>
  )
}
