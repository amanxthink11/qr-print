import { useState } from 'react'
import { brand } from '@brand'
import { isValidUpiVpa } from '@rules'
import PricingEditor from './PricingEditor'
import { friendlySaveError } from '../lib/errors'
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
    if (error) setMsg(friendlySaveError(error.message))
    else {
      onShopChange(data as Shop)
      setMsg('Saved.')
    }
  }

  return (
    <div className="stack-sm">
      <span className="label">UPI payments (Pro)</span>
      <span className="muted small">
        Customers get a "Pay with UPI" button with the amount filled in. Money goes straight to your account:{' '}
        {`${brand.name} takes no commission.`}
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

export default function SettingsPanel({ shop, onShopChange, settings, updateSettings }: Props) {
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

      <PricingEditor shop={shop} onShopChange={onShopChange} />

      <UpiSettings shop={shop} onShopChange={onShopChange} />
    </section>
  )
}