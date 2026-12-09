import { useEffect, useState } from 'react'
import { supabase } from './supabase'

/** Keeps the shop "online" for customers. Returns false after repeated failures. */
export function useHeartbeat(enabled: boolean): boolean {
  const [healthy, setHealthy] = useState(true)

  useEffect(() => {
    if (!enabled) return
    let misses = 0
    let busy = false
    const beat = async () => {
      if (busy) return
      busy = true
      try {
        const { data, error } = await supabase.rpc('shop_heartbeat')
        if (error || !data) throw error ?? new Error('no shop updated')
        misses = 0
        setHealthy(true)
      } catch {
        misses++
        if (misses === 1) await supabase.auth.refreshSession().catch(() => {})
        if (misses >= 2) setHealthy(false)
      } finally {
        busy = false
      }
    }

    const worker = new Worker(new URL('./ticker.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = () => void beat()
    const onWake = () => void beat()
    window.addEventListener('focus', onWake)
    window.addEventListener('online', onWake)
    return () => {
      worker.terminate()
      window.removeEventListener('focus', onWake)
      window.removeEventListener('online', onWake)
    }
  }, [enabled])

  return healthy
}
