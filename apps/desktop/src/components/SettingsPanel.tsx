import { useState } from 'react'
import { brand } from '@brand'
import { isValidUpiVpa } from '@rules'
import type { LocalSettings } from '../lib/settings'
import { supabase, type Shop } from '../lib/supabase'

interface Props {
  shop: Shop
  onShopChange: (shop: Shop) => void
  settings: LocalSettings
  updateSettings: (patch: Partial<LocalSettings>) => void
}

function UpiSettings({ shop, onShopChange }: { shop: Shop; onShopChange: (shop: Shop) => void }) {
  const [vpa, setVpa] = useState(shop.upi_vpa ?? '')
  const [name, setName] = useState(shop.upi_name ?? '')
  const [msg, setMsg] = useState<string | null>(null)

  async function save() {
    const cleanVpa = vpa.trim()
    if (cleanVpa && !isValidUpiVpa(cleanVpa)) {
      setMsg('That does not look like a UPI ID (example: shopname@okaxis).')
      return
    }
    const { data, error } = await supabase
      .from('shops')
      .update({ upi_vpa: cleanVpa || null, upi_name: name.trim() || null })
      .eq('id', shop.id)
      .select('*')
      .single()
    if (error) setMsg(error.message)
    else {
      onShopChange(data as Shop)
      setMsg('Saved.')
    }
  }

  return (
    <div className="stack-sm">
      <span className="label">UPI payments (Pro)</span>
      <span className="muted small">
        Customers get a "Pay with UPI" button with the amount filled in. Money goes straight to your account: {brand.name}
        takes no commission.
      </span>
      <label className="field">
        <span className="small">Your UPI ID</span>
        <input value={vpa} onChange={e => setVpa(e.target.value)} placeholder="shopname@okaxis" />
      </label>
      <label className="field">
        <span className="small">Name shown in the UPI app</span>
        <input value={name} onChange={e => setName(e.target.value)} placeholder={shop.name} maxLength={60} />
      </label>
      <div className="row">
        <button className="secondary" onClick={() => void save()}>
          Save UPI details
        </button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </div>
  )
}

const toRupees =(paise: number | null) => (paise === null ? '' : String(paise / 100))
const toPaise = (rupees: string): number | null => {
  const v = rupees.trim()
  if (!v) return null
  const n = Math.round(Number(v) * 100)
  return Number.isFinite(n) && n >= 0 && n <= 100000 ? n : null
}

export default function SettingsPanel({ shop, onShopChange, settings, updateSettings }: Props) {
  const [bw, setBw] = useState(toRupees(shop.price_bw_paise))
  const [color, setColor] = useState(toRupees(shop.price_color_paise))
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  async function savePrices() {
    const { data, error } = await supabase
      .from('shops')
      .update({ price_bw_paise: toPaise(bw), price_color_paise: toPaise(color) })
      .eq('id', shop.id)
      .select('*')
      .single()
    if (error) setSaveMsg(error.message)
    else {
      onShopChange(data as Shop)
      setSaveMsg('Saved.')
    }
  }

  return (
    <section className="panel stack" aria-labelledby="settings-title">
      <h2 id="settings-title">Shop settings</h2>

      <label className="check">
        <input type="checkbox" checked={settings.autoPrint} onChange={e => updateSettings({ autoPrint: e.target.checked })} />
        <span>
          Print new jobs automatically
          <small className="muted block">
            Off by default. Each job is tried automatically only once on this PC; if anything goes wrong it waits for you,
            so nothing is printed twice by itself.
          </small>
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.sound} onChange={e => updateSettings({ sound: e.target.checked })} />
        <span>Sound when a job arrives</span>
      </label>

      <div className="stack-sm">
        <span className="label">Price per page (shown to customers, optional)</span>
        <div className="row">
          <label className="field grow">
            <span className="small">B&amp;W ₹</span>
            <input inputMode="decimal" value={bw} onChange={e => setBw(e.target.value)} placeholder="e.g. 2" />
          </label>
          <label className="field grow">
            <span className="small">Colour ₹</span>
            <input inputMode="decimal" value={color} onChange={e => setColor(e.target.value)} placeholder="e.g. 10" />
          </label>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => void savePrices()}>
            Save prices
          </button>
          {saveMsg && (
            <span className="muted small" role="status">
              {saveMsg}
            </span>
          )}
        </div>
      </div>

      <UpiSettings shop={shop} onShopChange={onShopChange} />
    </section>
  )
}