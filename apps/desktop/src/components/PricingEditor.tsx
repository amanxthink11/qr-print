import { useState } from 'react'
import { estimateCharge, formatMoney, parseRupees, pricingFromShop, rupeesInput } from '@rules'
import { supabase, type Shop } from '../lib/supabase'
import { friendlySaveError } from '../lib/errors'

const FIELDS = [
  { key: 'price_bw_paise', label: 'B&W, per page', hint: 'e.g. 2' },
  { key: 'price_color_paise', label: 'Colour, per page', hint: 'e.g. 10' },
  { key: 'price_bw_duplex_paise', label: 'B&W two-sided, per side', hint: 'blank = same as one-sided' },
  { key: 'price_color_duplex_paise', label: 'Colour two-sided, per side', hint: 'blank = same as one-sided' },
  { key: 'price_letter_extra_paise', label: 'Letter paper, extra per sheet', hint: 'blank = none' },
  { key: 'price_legal_extra_paise', label: 'Legal paper, extra per sheet', hint: 'blank = none' },
] as const

type Key = (typeof FIELDS)[number]['key']

/**
 * Per-page prices shown to customers as an ESTIMATE. The shop records what it
 * actually received on each job; reports keep both apart.
 */
export default function PricingEditor({ shop, onShopChange }: { shop: Shop; onShopChange: (s: Shop) => void }) {
  // Two-sided rates and paper surcharges need the Phase 5 server update. Until
  // then the shop row has no such columns: show and save only the basic prices.
  const extended = 'price_bw_duplex_paise' in shop
  const fields = extended ? FIELDS : FIELDS.filter(f => f.key === 'price_bw_paise' || f.key === 'price_color_paise')
  const [text, setText] = useState<Record<Key, string>>(
    () => Object.fromEntries(FIELDS.map(f => [f.key, rupeesInput(shop[f.key])])) as Record<Key, string>,
  )
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null)

  const parsed = Object.fromEntries(FIELDS.map(f => [f.key, parseRupees(text[f.key])])) as Record<Key, ReturnType<typeof parseRupees>>
  const invalid = fields.filter(f => !parsed[f.key].ok)
  const draft = Object.fromEntries(
    fields.map(f => [f.key, parsed[f.key].ok ? (parsed[f.key] as { value: number | null }).value : shop[f.key]]),
  ) as Partial<Record<Key, number | null>>
  const pricing = pricingFromShop({ ...shop, ...draft })
  const example = estimateCharge({ pages: 10, copies: 2, color: false, duplex: true, paper: 'A4' }, pricing)
  const exampleColor = estimateCharge({ pages: 3, copies: 1, color: true, duplex: false, paper: 'A4' }, pricing)

  async function save() {
    if (invalid.length) return
    const { data, error } = await supabase.from('shops').update(draft).eq('id', shop.id).select('*').single()
    if (error) setMsg({ tone: 'bad', text: friendlySaveError(error.message) })
    else {
      onShopChange(data as Shop)
      setMsg({ tone: 'muted', text: 'Prices saved. New uploads use them; jobs already received keep their estimate.' })
    }
  }

  return (
    <div className="stack-sm">
      <span className="label">Prices (shown to customers as an estimate, optional)</span>
      <div className="price-grid">
        {fields.map(f => (
          <label key={f.key} className="field">
            <span className="small">{f.label} (₹)</span>
            <input
              inputMode="decimal"
              value={text[f.key]}
              placeholder={f.hint}
              onChange={e => setText(t => ({ ...t, [f.key]: e.target.value }))}
              aria-invalid={!parsed[f.key].ok || undefined}
            />
            {!parsed[f.key].ok && <span className="small bad">{(parsed[f.key] as { error: string }).error}</span>}
          </label>
        ))}
      </div>
      {!extended && (
        <p className="muted small">Two-sided and paper-size prices become available after the next server update.</p>
      )}
      {(example || exampleColor) && (
        <p className="muted small">
          Example: {example && <>10 pages × 2 copies, two-sided B&amp;W = {formatMoney(example.total)} ({example.sheets} sheets)</>}
          {example && exampleColor && '; '}
          {exampleColor && <>3 colour pages = {formatMoney(exampleColor.total)}</>}.
        </p>
      )}
      <div className="row">
        <button className="secondary" onClick={() => void save()} disabled={invalid.length > 0}>
          Save prices
        </button>
        {msg && (
          <span className={`small ${msg.tone}`} role="status">
            {msg.text}
          </span>
        )}
      </div>
    </div>
  )
}
