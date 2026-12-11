import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Presence = 'online' | 'reconnecting' | 'offline'

export interface HeartbeatState {
  presence: Presence
  /** Last time the server confirmed this shop is online. */
  lastOk: Date | null
}

/**
 * Keeps the shop "online" for customers (the server stamps last_seen_at with
 * its own clock; customers see "online" for 90 s after the last beat).
 */
export function useHeartbeat(enabled: boolean): HeartbeatState {
  const [state, setState] = useState<HeartbeatState>({ presence: 'reconnecting', lastOk: null })

  useEffect(() => {
    if (!enabled) return
    let misses = 0
    let busy = false
    const beat = async () => {
      if (busy) return
      if (!navigator.onLine) {
        setState(s => ({ ...s, presence: 'offline' }))
        return
      }
      busy = true
      try {
        const { data, error } = await supabase.rpc('shop_heartbeat')
        if (error || !data) throw error ?? new Error('no shop updated')
        misses = 0
        setState({ presence: 'online', lastOk: new Date() })
      } catch {
        misses++
        if (misses === 1) await supabase.auth.refreshSession().catch(() => {})
        setState(s => ({ ...s, presence: misses >= 3 ? 'offline' : 'reconnecting' }))
      } finally {
        busy = false
      }
    }

    const worker = new Worker(new URL('./ticker.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = () => void beat()
    const onWake = () => void beat()
    const onOffline = () => setState(s => ({ ...s, presence: 'offline' }))
    window.addEventListener('focus', onWake)
    window.addEventListener('online', onWake)
    window.addEventListener('offline', onOffline)
    return () => {
      worker.terminate()
      window.removeEventListener('focus', onWake)
      window.removeEventListener('online', onWake)
      window.removeEventListener('offline', onOffline)
    }
  }, [enabled])

  return state
}
