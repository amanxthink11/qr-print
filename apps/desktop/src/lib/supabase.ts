import { createClient } from '@supabase/supabase-js'
import type { JobStatus, Orientation, PaperSize, PaymentMethod, PaymentStatus } from '@rules'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const PORTAL_URL = ((import.meta.env.VITE_PORTAL_URL as string | undefined) ?? '').replace(/\/+$/, '')

export const configError = !url || !key
  ? 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set. Copy .env.example to .env at the repo root and rebuild.'
  : null

export const supabase = createClient(url ?? 'http://invalid.localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
})

export interface Shop {
  id: string
  owner_id: string
  name: string
  accepting_jobs: boolean
  price_bw_paise: number | null
  price_color_paise: number | null
  last_seen_at: string | null
  created_at: string
  plan: 'free' | 'pro'
  plan_expires_at: string | null
  upi_vpa: string | null
  upi_name: string | null
  price_bw_duplex_paise: number | null
  price_color_duplex_paise: number | null
  price_letter_extra_paise: number | null
  price_legal_extra_paise: number | null
}

/** One day of shop figures (India time). estimated_* and confirmed_* are never mixed. */
export interface DailyStats {
  shop_id: string
  day: string
  jobs_received: number
  jobs_printed: number
  jobs_rejected: number
  sides_printed: number
  sheets_printed: number
  /** Sum of estimates (price list) for printed jobs. Not money received. */
  estimated_paise: number
  printed_without_price: number
  paid_jobs: number
  /** Sum the shop marked as received. */
  confirmed_paise: number
  unverified_jobs: number
  /** Estimates of printed jobs not marked paid. */
  outstanding_paise: number
}

export interface ShopBilling {
  shop_id: string
  plan: 'free' | 'pro'
  plan_expires_at: string | null
  jobs_this_month: number
  monthly_limit: number
}

export interface Job {
  id: string
  shop_id: string
  customer_name: string
  file_name: string
  storage_path: string
  size_bytes: number | null
  page_count: number | null
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
  orientation: Orientation
  status: JobStatus
  reject_reason: string | null
  file_deleted_at: string | null
  created_at: string
  updated_at: string
  expires_at: string
  page_ranges: string | null
  selected_pages: number | null
  estimated_paise: number | null
  payment_status: PaymentStatus
  payment_method: PaymentMethod | null
  payment_amount_paise: number | null
  payment_claimed_at: string | null
  payment_confirmed_at: string | null
}

export const shopUrl = (shopId: string) => `${PORTAL_URL}/s/${shopId}`
