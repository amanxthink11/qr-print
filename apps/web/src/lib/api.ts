import { createClient } from '@supabase/supabase-js'
import type { JobStatus, PrintOptions } from '@rules'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configError =
  !url || !key ? 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set. Copy .env.example to .env.' : null

// Customers never sign in: no session is stored in the browser.
export const supabase = createClient(url ?? 'http://invalid.localhost', key ?? 'missing', {
  auth: { persistSession: false, autoRefreshToken: false },
})

export interface PublicShop {
  id: string
  name: string
  accepting_jobs: boolean
  is_live: boolean
  price_bw_paise: number | null
  price_color_paise: number | null
  upi_enabled: boolean
}

export interface PublicJob {
  status: JobStatus
  reject_reason: string | null
  file_name: string
  page_count: number | null
  copies: number
  color: boolean
  duplex: boolean
  paper: string
  created_at: string
  shop_id: string
  shop_name: string
  price_bw_paise: number | null
  price_color_paise: number | null
  upi_vpa: string | null
  upi_name: string | null
}

export async function getShop(shopId: string): Promise<PublicShop | null> {
  const { data, error } = await supabase.rpc('shop_public', { p_shop_id: shopId })
  if (error) throw new Error('Could not reach the print service. Check your internet connection.')
  return (data as PublicShop[])[0] ?? null
}

export async function getJobStatus(jobId: string, token: string): Promise<PublicJob | null> {
  const { data, error } = await supabase.rpc('job_status_public', { p_job_id: jobId, p_token: token })
  if (error) throw new Error('Could not load status')
  return (data as PublicJob[])[0] ?? null
}

async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    // FunctionsHttpError carries the Response: surface the server's message.
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      const payload = await ctx.json().catch(() => null)
      if (payload?.error) throw new Error(payload.error)
    }
    throw new Error('Could not reach the print service. Please try again.')
  }
  return data as T
}

export interface SubmitInput {
  shopId: string
  customerName: string
  fileName: string
  pdf: Uint8Array
  options: PrintOptions
}

export interface SubmittedJob {
  jobId: string
  statusToken: string
}

/** create-job -> upload to signed URL -> submit-job. */
export async function submitPrintJob(input: SubmitInput, onStep: (step: 'create' | 'upload' | 'verify') => void): Promise<SubmittedJob> {
  onStep('create')
  const created = await callFunction<{ jobId: string; statusToken: string; uploadPath: string; uploadToken: string }>(
    'create-job',
    {
      shopId: input.shopId,
      customerName: input.customerName,
      fileName: input.fileName,
      sizeBytes: input.pdf.byteLength,
      options: input.options,
    },
  )

  onStep('upload')
  const blob = new Blob([input.pdf as BlobPart], { type: 'application/pdf' })
  const { error: upErr } = await supabase.storage
    .from('jobs')
    .uploadToSignedUrl(created.uploadPath, created.uploadToken, blob, { contentType: 'application/pdf' })
  if (upErr) throw new Error('Upload failed. Please check your connection and try again.')

  onStep('verify')
  await callFunction('submit-job', { jobId: created.jobId, statusToken: created.statusToken })
  return { jobId: created.jobId, statusToken: created.statusToken }
}
