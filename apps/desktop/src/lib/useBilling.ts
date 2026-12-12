import { useCallback, useEffect, useState } from 'react'
import { supabase, type ShopBilling } from './supabase'

/** Plan + this month's usage for the signed-in shop, refreshed every 5 minutes. */
export function useBilling(refreshKey = 0) {
  const [billing, setBilling] = useState<ShopBilling | null>(null)

  const reload = useCallback(async () => {
    const { data } = await supabase.rpc('my_shop_billing')
    const row = (data as ShopBilling[] | null)?.[0] ?? null
    setBilling(row)
    return row
  }, [])

  useEffect(() => {
    void reload()
    const timer = setInterval(() => void reload(), 5 * 60_000)
    return () => clearInterval(timer)
  }, [reload, refreshKey])

  return { billing, reload }
}
