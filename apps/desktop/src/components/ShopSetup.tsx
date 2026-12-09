import { useState } from 'react'
import { isValidShopId, slugifyShopId } from '@rules'
import { shopUrl, supabase, type Shop } from '../lib/supabase'

export default function ShopSetup({ onCreated }: { onCreated: (shop: Shop) => void }) {
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const [idEdited, setIdEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const effectiveId = idEdited ? id : slugifyShopId(name)
  const idOk = isValidShopId(effectiveId)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!idOk) return
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('shops')
      .insert({ id: effectiveId, name: name.trim() })
      .select('*')
      .single()
    setBusy(false)
    if (error) {
      setError(error.code === '23505' ? 'That shop link is already taken. Try another.' : error.message)
      return
    }
    onCreated(data as Shop)
  }

  return (
    <div className="center-screen">
      <form className="panel narrow stack" onSubmit={submit}>
        <div>
          <h1>Set up your shop</h1>
          <p className="muted">Customers will see this name when they scan your QR code.</p>
        </div>
        <label className="field">
          <span>Shop name</span>
          <input value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={80} required />
        </label>
        <label className="field">
          <span>Shop link</span>
          <input
            value={effectiveId}
            onChange={e => {
              setIdEdited(true)
              setId(e.target.value.toLowerCase())
            }}
            maxLength={40}
            required
          />
          <small className={idOk || !effectiveId ? 'muted' : 'error-text'}>
            {idOk ? shopUrl(effectiveId) : '3-40 characters: lowercase letters, numbers and dashes.'}
          </small>
        </label>
        <p className="muted small">The link can't be changed later, because it is printed on your QR poster.</p>
        {error && <div className="notice error">{error}</div>}
        <button className="primary" disabled={busy || !idOk || name.trim().length < 2}>
          {busy ? 'Creating…' : 'Create shop'}
        </button>
        <button type="button" className="link-button" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </form>
    </div>
  )
}
