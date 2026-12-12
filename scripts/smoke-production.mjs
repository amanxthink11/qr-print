// Production smoke test as a CUSTOMER (public key only, no secrets):
// create-job -> signed upload -> submit-job -> job_status_public -> job_claim_payment.
// Uses a synthetic PDF. Prints only non-personal fields.
// Usage: node scripts/smoke-production.mjs <shopId> <synthetic.pdf>
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const [shopId, pdfPath] = process.argv.slice(2)
if (!shopId || !pdfPath) throw new Error('usage: smoke-production.mjs <shopId> <pdf>')
const env = Object.fromEntries(
  readFileSync(join(import.meta.dirname, '..', '.env'), 'utf8')
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter(l => /^[A-Z_]+=/.test(l))
    .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
)
const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } })
const pdf = readFileSync(pdfPath)
const step = (name, ok, detail = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
const t0 = Date.now()

const shop = await sb.rpc('shop_public', { p_shop_id: shopId })
step('shop_public returns the shop with new price fields', !shop.error && shop.data?.length === 1 && 'price_bw_duplex_paise' in shop.data[0], shop.error?.message ?? '')

const created = await sb.functions.invoke('create-job', {
  body: {
    shopId,
    customerName: 'PrintMonk deploy check',
    fileName: 'deploy-check.pdf',
    sizeBytes: pdf.length,
    options: { copies: 1, color: false, duplex: false, paper: 'A4', orientation: 'portrait' },
    pageRanges: '2',
  },
})
step('create-job accepts the job with a page range', !created.error && !!created.data?.jobId, created.error ? String(created.error.context?.status ?? created.error.message) : '')
if (created.error) process.exit(1)
const { jobId, statusToken, uploadPath, uploadToken } = created.data

const up = await sb.storage.from('jobs').uploadToSignedUrl(uploadPath, uploadToken, new Blob([pdf], { type: 'application/pdf' }), { contentType: 'application/pdf' })
step('signed upload', !up.error, up.error?.message ?? '')

const submitted = await sb.functions.invoke('submit-job', { body: { jobId, statusToken } })
step('submit-job validates and queues it', !submitted.error && submitted.data?.status === 'pending', JSON.stringify(submitted.data ?? submitted.error?.message))

const status = await sb.rpc('job_status_public', { p_job_id: jobId, p_token: statusToken })
const s = status.data?.[0]
step('status page data', !status.error && s?.status === 'pending', s ? `status=${s.status} pages=${s.page_count} ranges=${s.page_ranges} selected=${s.selected_pages} estimate_paise=${s.estimated_paise} payment=${s.payment_status}` : status.error?.message)
step('page range resolved on the server', s?.page_ranges === '2' && s?.selected_pages === 1 && s?.page_count === 3)

const wrong = await sb.rpc('job_status_public', { p_job_id: jobId, p_token: statusToken.slice(0, -2) + 'xx' })
step('wrong token sees nothing', !wrong.error && wrong.data?.length === 0)

const claim = await sb.rpc('job_claim_payment', { p_job_id: jobId, p_token: statusToken })
step('customer "I have paid" -> unverified (not paid)', claim.data === 'unverified', String(claim.data ?? claim.error?.message))

const anonRead = await sb.from('print_jobs').select('id').limit(1)
step('anon still cannot read jobs', !!anonRead.error || (anonRead.data ?? []).length === 0, anonRead.error?.code ?? 'no rows')

console.log(`job ${jobId.slice(0, 8)} left pending in the shop queue (name "PrintMonk deploy check"); ${Date.now() - t0} ms`)
