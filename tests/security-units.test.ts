import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseWebhook, verifySignature } from '../supabase/functions/_shared/billing.ts'
import { hmacSha256Hex, ipHash } from '../supabase/functions/_shared/crypto.ts'
import { createLogger, redact, resetAlertThrottle } from '../supabase/functions/_shared/log.ts'
import { checkPages, scanPdf } from '../supabase/functions/_shared/pdfCheck.ts'
import { upiPayLink } from '../supabase/functions/_shared/jobRules.ts'
import { dicts } from '../apps/web/src/lib/i18n.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const root = join(__dirname, '..')

describe('Razorpay webhook verification and parsing', () => {
  const secret = 'whsec_test'
  const body = JSON.stringify({
    event: 'subscription.charged',
    created_at: 1798761600,
    payload: {
      subscription: { entity: { id: 'sub_ABC', customer_id: 'cust_1', current_end: 1801440000, status: 'active', plan_id: 'plan_1', notes: { shop_name: 'X' } } },
      payment: { entity: { id: 'pay_1', amount: 19900, currency: 'INR', status: 'captured', method: 'upi', email: 'a@b.c', contact: '+919999999999', vpa: 'a@upi', card: { last4: '1234' } } },
    },
  })

  it('accepts only the exact HMAC signature', async () => {
    const sig = await hmacSha256Hex(secret, body)
    expect(await verifySignature(secret, body, sig)).toBe(true)
    expect(await verifySignature(secret, body, sig.toUpperCase())).toBe(true)
    expect(await verifySignature(secret, body + ' ', sig)).toBe(false)
    expect(await verifySignature('other', body, sig)).toBe(false)
    expect(await verifySignature(secret, body, null)).toBe(false)
    expect(await verifySignature('', body, sig)).toBe(false)
  })

  it('normalises the event and orders it by Razorpay time', () => {
    const r = parseWebhook(body, 'evt_123')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value).toMatchObject({
      eventId: 'evt_123',
      event: 'subscription.charged',
      subscriptionId: 'sub_ABC',
      customerId: 'cust_1',
      periodEnd: new Date(1801440000 * 1000).toISOString(),
      eventAt: new Date(1798761600 * 1000).toISOString(),
    })
  })

  it('stores no e-mail, phone, UPI id, card or notes', () => {
    const r = parseWebhook(body, 'evt_123')
    if (!r.ok) throw new Error()
    const stored = JSON.stringify(r.value.minimal)
    for (const leak of ['a@b.c', '+919999999999', 'a@upi', '1234', 'shop_name']) expect(stored).not.toContain(leak)
    expect(stored).toContain('pay_1')
  })

  it('derives a stable event id when the header is missing or malformed', () => {
    const a = parseWebhook(body, null)
    const b = parseWebhook(body, 'bad id with spaces')
    if (!a.ok || !b.ok) throw new Error()
    expect(a.value.eventId).toBe('subscription.charged:sub_ABC:1801440000:1798761600')
    expect(b.value.eventId).toBe(a.value.eventId)
  })

  it('rejects malformed bodies', () => {
    expect(parseWebhook('not json', 'e')).toMatchObject({ ok: false, status: 400 })
    expect(parseWebhook('[]', 'e')).toMatchObject({ ok: false, status: 400 })
    expect(parseWebhook('{}', 'e')).toMatchObject({ ok: false, status: 400 })
    expect(parseWebhook('x'.repeat(300 * 1024), 'e')).toMatchObject({ ok: false, status: 413 })
  })

  it('ignores ids with unexpected characters (no injection into the event id)', () => {
    const r = parseWebhook(JSON.stringify({ event: 'subscription.activated', payload: { subscription: { entity: { id: "sub'; drop table shops;--" } } } }), null)
    if (!r.ok) throw new Error()
    expect(r.value.subscriptionId).toBeNull()
  })
})

describe('structured logging never leaks sensitive data', () => {
  beforeEach(() => resetAlertThrottle())

  it('redacts sensitive keys at any depth and truncates long strings', () => {
    const out = redact({
      job_id: 'j1',
      statusToken: 'secret-token',
      headers: { authorization: 'Bearer x', 'x-razorpay-signature': 'sig', 'x-forwarded-for': '1.2.3.4' },
      customer_name: 'Asha',
      upi_vpa: 'a@upi',
      payload: { anything: 1 },
      file: new Uint8Array([1, 2, 3]),
      note: 'y'.repeat(1000),
    }) as Record<string, unknown>
    const s = JSON.stringify(out)
    for (const leak of ['secret-token', 'Bearer x', 'sig"', '1.2.3.4', 'Asha', 'a@upi', '"anything"']) expect(s).not.toContain(leak)
    expect(out.job_id).toBe('j1')
    expect((out.note as string).length).toBeLessThan(310)
  })

  it('writes one JSON line per event with function and request id', () => {
    const lines: string[] = []
    const log = createLogger({ fn: 'create-job', requestId: 'req-12345678', env: () => undefined, write: l => lines.push(l) })
    log.info('job.created', { job_id: 'j1', statusToken: 't' })
    const rec = JSON.parse(lines[0])
    expect(rec).toMatchObject({ level: 'info', fn: 'create-job', request_id: 'req-12345678', event: 'job.created', job_id: 'j1', statusToken: '[redacted]' })
  })

  it('alerts go to the webhook (throttled) and carry no sensitive fields', async () => {
    const fetchMock = vi.fn(async () => new Response('ok'))
    const env = (k: string) => (k === 'ALERT_WEBHOOK_URL' ? 'https://hooks.example.test/x' : undefined)
    const log = createLogger({ fn: 'cleanup', env, write: () => {}, fetch: fetchMock as unknown as typeof fetch })
    await log.alert('retention_at_risk', 'Some documents are past their deletion deadline', { overdue_files: 2, customer_name: 'Asha' })
    await log.alert('retention_at_risk', 'again', {})
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string
    expect(sent).toContain('cleanup: Some documents are past their deletion deadline')
    expect(sent).not.toContain('Asha')
  })

  it('alert delivery problems never throw, and non-https webhooks are ignored', async () => {
    const failing = vi.fn(async () => {
      throw new Error('network down')
    })
    const log = createLogger({ fn: 'x', env: () => 'https://hooks.example.test/x', write: () => {}, fetch: failing as unknown as typeof fetch })
    await expect(log.alert('k', 'm')).resolves.toBeUndefined()
    const plain = vi.fn()
    const log2 = createLogger({ fn: 'y', env: () => 'http://insecure.example.test', write: () => {}, fetch: plain as unknown as typeof fetch })
    await log2.alert('k', 'm')
    expect(plain).not.toHaveBeenCalled()
  })

  it('Edge Functions do not log raw errors, bodies or tokens', () => {
    for (const fn of ['create-job', 'submit-job', 'billing-webhook', 'cleanup', 'create-subscription', 'ops-health']) {
      const src = readFileSync(join(root, 'supabase', 'functions', fn, 'index.ts'), 'utf8')
      expect(src, fn).not.toMatch(/console\.(log|error|warn)/)
      for (const line of src.split('\n').filter(l => /\blog\.\w+\(/.test(l))) {
        expect(line, fn).not.toMatch(/statusToken|customer_name|storage_path|\braw\b(?!\.length)|file_name|upi_vpa/)
      }
    }
  })
})

describe('PDF structural checks', () => {
  async function realPdf(pages = 1) {
    const doc = await PDFDocument.create()
    for (let i = 0; i < pages; i++) doc.addPage([595, 842])
    return doc.save()
  }

  it('accepts a normal PDF', async () => {
    const s = scanPdf(await realPdf())
    expect(s.ok).toBe(true)
    expect(s.version).toMatch(/^1\.\d$/)
  })

  it('rejects files that are not PDFs or hide HTML before the header', () => {
    expect(scanPdf(enc('hello world %%EOF')).ok).toBe(false)
    expect(scanPdf(enc('<html><script>x</script>%PDF-1.7\n%%EOF')).ok).toBe(false)
    expect(scanPdf(enc(' '.repeat(1100) + '%PDF-1.7\n%%EOF')).ok).toBe(false)
    expect(scanPdf(new Uint8Array()).error).toBe('The file is empty')
  })

  it('rejects truncated uploads', async () => {
    const full = await realPdf()
    expect(scanPdf(full.slice(0, full.length - 50)).error).toMatch(/incomplete/)
  })

  it('rejects Launch actions, flags JavaScript, attachments and encryption', () => {
    expect(scanPdf(enc('%PDF-1.7\n1 0 obj << /S /Launch /F (cmd.exe) >> endobj\n%%EOF')).ok).toBe(false)
    const flagged = scanPdf(enc('%PDF-1.7\n<< /JS (app.alert(1)) /EmbeddedFiles 3 0 R /Encrypt 4 0 R >>\n%%EOF'))
    expect(flagged).toMatchObject({ ok: true, flags: { javascript: true, embeddedFiles: true, encrypted: true } })
    // Different names that merely start with the same letters are fine.
    expect(scanPdf(enc('%PDF-1.7\n<< /LaunchUrlish 1 >>\n%%EOF')).ok).toBe(true)
  })

  it('checks page count and page sizes', () => {
    expect(checkPages([])).toMatchObject({ ok: false })
    expect(checkPages(Array.from({ length: 301 }, () => ({ width: 595, height: 842 })))).toMatchObject({ ok: false })
    expect(checkPages([{ width: 0, height: 842 }])).toMatchObject({ ok: false })
    expect(checkPages([{ width: 99999, height: 842 }])).toMatchObject({ ok: false })
    expect(checkPages([{ width: Number.NaN, height: 842 }])).toMatchObject({ ok: false })
    expect(checkPages([{ width: 595, height: 842 }, { width: 842, height: 595 }])).toEqual({ ok: true })
  })
})

describe('rate-limit keys', () => {
  it('IP hashes are keyed (not reversible without the server secret)', async () => {
    const a = await ipHash('203.0.113.7', 'k1')
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(await ipHash('203.0.113.7', 'k2')).not.toBe(a)
    await expect(ipHash('203.0.113.7', '')).rejects.toThrow()
  })
})

describe('UPI deep links are not payment verification', () => {
  it('the customer copy never claims a payment happened or was verified', () => {
    for (const lang of ['en', 'hi'] as const) {
      const d = dicts[lang]
      expect(d.payDirect).not.toMatch(/^Paid/)
      expect(d.payShow).toMatch(/PrintMonk/)
    }
    expect(dicts.en.payShow).toMatch(/does not see or confirm/)
  })

  it('opening the UPI link changes nothing; the customer can only report "unverified"', () => {
    const src = readFileSync(join(root, 'apps', 'web', 'src', 'pages', 'JobStatus.tsx'), 'utf8')
    // Job status and payment status are separate things on the page.
    expect(src).toMatch(/status_\$\{job\.status\}/)
    expect(src).toMatch(/payment_\$\{pay\.state\}/)
    // The pay link is a plain link: no click handler records anything.
    const anchor = /<a[^>]*href=\{payLink\}[^>]*>/.exec(src)?.[0] ?? ''
    expect(anchor).not.toBe('')
    expect(anchor).not.toMatch(/onClick/)
    // The only payment call from the portal is the customer's report.
    expect(src.match(/claimPayment\(/g)?.length).toBe(1)
    expect(src).not.toMatch(/payment_status:\s*'paid'/)
    // The customer RPC can only move unpaid -> unverified.
    const sql = readFileSync(join(root, 'supabase', 'migrations', '20261214000000_phase5_business.sql'), 'utf8')
    const rpc = sql.slice(sql.indexOf('create function public.job_claim_payment'), sql.indexOf('create function public.job_sheets'))
    expect(rpc).toMatch(/set payment_status = 'unverified'/)
    expect(rpc).not.toMatch(/'paid'/)
  })

  it('links carry the amount and payee only (opened in the customer\'s own UPI app)', () => {
    const link = upiPayLink({ vpa: 'shop@okbank', name: 'Shop', amountPaise: 1250, note: 'Print abc' })
    expect(link).toBe('upi://pay?pa=shop%40okbank&pn=Shop&am=12.50&cu=INR&tn=Print%20abc')
  })
})

describe('no service-role secrets in client code', () => {
  it.each(['apps/web/src', 'apps/desktop/src', 'shared'])('%s never references the service role', dir => {
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process')
    const r = spawnSync('git', ['grep', '-n', '-i', '-E', 'service_role|SERVICE_ROLE_KEY|sb_secret_|RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET', '--', dir], {
      cwd: root,
      encoding: 'utf8',
    })
    expect(r.status, r.stderr).toBe(1) // 1 = no match
    expect(r.stdout.trim()).toBe('')
  })
})

describe('Phase 6: deploy-order safety and release config', () => {
  it('portal: a database without payment states behaves like v0.2.0 (pay link, no broken label)', async () => {
    const { paymentUi } = await import('../apps/web/src/lib/payment.ts')
    expect(paymentUi({ status: 'printed' }, true, true)).toEqual({ showStatus: false, state: null, showPayLink: true, showClaim: false })
    expect(paymentUi({ status: 'printed', payment_status: 'unpaid' }, true, true)).toMatchObject({ showStatus: true, showPayLink: true, showClaim: true })
    expect(paymentUi({ status: 'printed', payment_status: 'unverified' }, true, true)).toMatchObject({ showStatus: true, showPayLink: false, showClaim: false })
    expect(paymentUi({ status: 'printed', payment_status: 'paid' }, true, true)).toMatchObject({ showPayLink: false })
    expect(paymentUi({ status: 'rejected', payment_status: 'unpaid' }, true, true)).toMatchObject({ showStatus: false, showPayLink: false })
    expect(paymentUi({ status: 'printed', payment_status: 'weird' }, true, true).showStatus).toBe(false)
  })

  it('desktop release CSP has no local-development endpoints (only devCsp does)', () => {
    const conf = JSON.parse(readFileSync(join(root, 'apps', 'desktop', 'src-tauri', 'tauri.conf.json'), 'utf8'))
    expect(conf.app.security.csp['connect-src']).not.toMatch(/localhost:|127\.0\.0\.1/)
    expect(conf.app.security.devCsp['connect-src']).toMatch(/localhost:54321/)
    expect(conf.identifier).toBe('org.qrprint.desk') // never change: shops would lose settings and sign-in
  })

  it('the SumatraPDF notice names the exact bundled version and its source tag', () => {
    const notice = readFileSync(join(root, 'apps', 'desktop', 'src-tauri', 'resources', 'sumatra', 'LICENSE-SumatraPDF.txt'), 'utf8')
    expect(notice).toMatch(/Version:\s+3\.6\.1/)
    expect(notice).toMatch(/tree\/3\.6\.1rel/)
    expect(notice).toMatch(/GNU Affero General Public License/)
  })
})
describe('Deployment safety (workflow)', () => {
  const wf = readFileSync(join(root, '.github', 'workflows', 'deploy-supabase.yml'), 'utf8')

  it('production backend deploys are manual only: no push trigger', () => {
    const on = wf.slice(wf.indexOf('\non:'), wf.indexOf('\npermissions:'))
    expect(on).toMatch(/workflow_dispatch:/)
    expect(on).not.toMatch(/\bpush:/)
    expect(wf).toMatch(/environment: production/)
    expect(wf).toMatch(/"deploy production"/)
  })

  it('deploys every Edge Function in the repository', () => {
    const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs')
    const dir = join(root, 'supabase', 'functions')
    const fns = readdirSync(dir).filter(f => !f.startsWith('_') && statSync(join(dir, f)).isDirectory())
    const listed = (/FUNCTIONS: (.*)/.exec(wf)?.[1] ?? '').trim().split(/\s+/)
    expect([...listed].sort()).toEqual([...fns].sort())
  })
})