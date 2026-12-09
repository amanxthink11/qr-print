import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import Login from './components/Login'
import ShopSetup from './components/ShopSetup'
import Dashboard from './components/Dashboard'
import { configError, supabase, type Shop } from './lib/supabase'

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [shop, setShop] = useState<Shop | null | undefined>(undefined)
  const [shopError, setShopError] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id
  const loadShop = useCallback(async () => {
    if (!userId) return
    const { data, error } = await supabase.from('shops').select('*').eq('owner_id', userId).maybeSingle()
    if (error) setShopError(error.message)
    else {
      setShopError(null)
      setShop((data as Shop | null) ?? null)
    }
  }, [userId])

  useEffect(() => {
    setShop(undefined)
    void loadShop()
  }, [loadShop])

  if (configError) return <div className="center-screen"><div className="notice error">{configError}</div></div>
  if (session === undefined) return <div className="center-screen muted">Loading…</div>
  if (!session) return <Login />
  if (shopError)
    return (
      <div className="center-screen">
        <div className="notice error">Could not load your shop: {shopError}</div>
        <button className="secondary" onClick={() => void loadShop()}>Retry</button>
      </div>
    )
  if (shop === undefined) return <div className="center-screen muted">Loading your shop…</div>
  if (shop === null) return <ShopSetup onCreated={setShop} />
  return <Dashboard shop={shop} onShopChange={setShop} />
}
