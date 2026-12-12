// Upgrade compatibility: start from the schema production runs today
// (migrations up to 20261212000000, verified read-only on 2026-12-12), load
// data shaped like v0.2.0 records, then apply the Phase 4 and 5 migrations.
// Existing QR links, accounts, jobs, tokens and old clients must keep working.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ANON, SERVICE, sha256Hex, TestDb, user } from './db/harness'

const PRODUCTION_VERSION = '20261212000000'
const OWNER = '00000000-0000-4000-8000-00000000aa01'
const TOKEN = 'legacy-customer-token-from-v020-0123456789'
const PRINTED = '40000000-0000-4000-8000-000000000001'
const PENDING = '40000000-0000-4000-8000-000000000002'
const UPLOADING = '40000000-0000-4000-8000-000000000003'
let db: TestDb
let applied: string[]
let upiErrorBefore: string | undefined

beforeAll(async () => {
  db = await TestDb.create({ until: PRODUCTION_VERSION })
  const hash = await sha256Hex(TOKEN)
  await db.admin(`insert into auth.users (id, email) values ($1, 'owner@example.test')`, [OWNER])
  // A v0.2.0 shop: created through RLS like the old desktop app did.
  await db.as(user(OWNER), `insert into public.shops (id, name, price_bw_paise) values ('aman-singh', 'Aman Singh', 200)`)
  for (const [id, status, deleted] of [
    [PRINTED, 'printed', true],
    [PENDING, 'pending', false],
    [UPLOADING, 'uploading', false],
  ] as const) {
    await db.as(
      SERVICE,
      `insert into public.print_jobs (id, shop_id, customer_name, file_name, storage_path, status, status_token_hash, page_count, copies, file_deleted_at)
       values ($1::uuid, 'aman-singh', 'Asha', 'notes.pdf', 'aman-singh/' || $1::text || '.pdf', $2::public.job_status, $3, 4, 2, case when $4 then now() end)`,
      [id, status, hash, deleted],
    )
  }
  await db.as(SERVICE, `insert into public.billing_events (event_id, event, payload) values ('evt_legacy', 'subscription.activated', '{"a":1}')`)
  // Bug present in production today: the UPI check uses {1,256}, which
  // PostgreSQL rejects (max 255), so saving any UPI ID fails.
  upiErrorBefore = (await db.tryAs(user(OWNER), `update public.shops set upi_vpa = 'amanxthink11@pingpay' where id = 'aman-singh'`)).error
  applied = await db.migrate({ from: PRODUCTION_VERSION })
}, 60_000)

afterAll(() => db.close())

describe('upgrade from the production schema', () => {
  it('applies exactly the pending migrations', () => {
    expect(applied).toEqual(['20261213000000', '20261214000000', '20261215000000'])
  })

  it('REGRESSION: saving a UPI ID failed on the production schema and works after the fix', async () => {
    expect(upiErrorBefore).toMatch(/invalid regular expression: invalid repetition count/)
    await db.as(user(OWNER), `update public.shops set upi_vpa = 'amanxthink11@pingpay', upi_name = 'Aman Singh' where id = 'aman-singh'`)
    expect((await db.admin(`select upi_vpa from public.shops where id = 'aman-singh'`))[0].upi_vpa).toBe('amanxthink11@pingpay')
    // Still validated: garbage and over-long handles are rejected.
    expect((await db.tryAs(user(OWNER), `update public.shops set upi_vpa = 'not a upi id' where id = 'aman-singh'`)).error).toMatch(/check constraint/)
    expect((await db.tryAs(user(OWNER), `update public.shops set upi_vpa = repeat('a', 256) || '@okaxis' where id = 'aman-singh'`)).error).toMatch(/check constraint/)
    await db.as(user(OWNER), `update public.shops set upi_vpa = repeat('a', 255) || '@okaxis' where id = 'aman-singh'`)
    await db.as(user(OWNER), `update public.shops set upi_vpa = null, upi_name = null where id = 'aman-singh'`)
  })

  it('keeps the shop, its QR link id, account and prices', async () => {
    const shop = await db.as(ANON, `select id, name, price_bw_paise, upi_enabled from public.shop_public('aman-singh')`)
    expect(shop).toEqual([{ id: 'aman-singh', name: 'Aman Singh', price_bw_paise: 200, upi_enabled: false }])
    expect((await db.as(user(OWNER), `select plan, monthly_limit from public.my_shop_billing()`))[0]).toEqual({ plan: 'free', monthly_limit: 100 })
  })

  it('keeps every job; old jobs get safe defaults', async () => {
    const rows = await db.admin(
      `select id::text, status::text, payment_status, estimated_paise, selected_pages, page_ranges, cleanup_attempts from public.print_jobs order by id`,
    )
    expect(rows).toEqual([
      { id: PRINTED, status: 'printed', payment_status: 'unpaid', estimated_paise: null, selected_pages: null, page_ranges: null, cleanup_attempts: 0 },
      { id: PENDING, status: 'pending', payment_status: 'unpaid', estimated_paise: null, selected_pages: null, page_ranges: null, cleanup_attempts: 0 },
      { id: UPLOADING, status: 'uploading', payment_status: 'unpaid', estimated_paise: null, selected_pages: null, page_ranges: null, cleanup_attempts: 0 },
    ])
  })

  it('old status links (/j/:id#token) still work', async () => {
    const r = await db.as(ANON, `select status::text, page_count, payment_status, estimated_paise from public.job_status_public($1, $2)`, [PENDING, TOKEN])
    expect(r).toEqual([{ status: 'pending', page_count: 4, payment_status: 'unpaid', estimated_paise: null }])
  })

  it('the v0.2.0 desktop status flow still works (pending -> printing -> printed)', async () => {
    await db.as(user(OWNER), `update public.print_jobs set status = 'printing' where id = $1 and status = 'pending'`, [PENDING])
    await db.as(user(OWNER), `update public.print_jobs set status = 'printed' where id = $1 and status = 'printing'`, [PENDING])
    expect((await db.admin(`select status::text from public.print_jobs where id = $1::uuid`, [PENDING]))[0].status).toBe('printed')
  })

  it('the v0.2.0 create-job insert (no page range, no estimate) is still accepted', async () => {
    await db.as(
      SERVICE,
      `insert into public.print_jobs (shop_id, customer_name, file_name, storage_path, size_bytes, copies, color, duplex, paper, orientation, status, status_token_hash, client_ip_hash)
       values ('aman-singh', 'Ravi', 'a.pdf', 'aman-singh/new.pdf', 100, 1, false, false, 'A4', 'portrait', 'uploading', 'h', 'iphash')`,
    )
  })

  it('legacy billing events are marked processed, not re-applied', async () => {
    expect((await db.admin(`select outcome, processed_at is not null p from public.billing_events where event_id = 'evt_legacy'`))[0]).toEqual({ outcome: 'legacy', p: true })
    expect((await db.as<{ h: Record<string, number> }>(SERVICE, `select public.ops_health() h`))[0].h.billing_unprocessed).toBe(0)
  })

  it('cleanup still picks up the abandoned upload once it is old', async () => {
    await db.admin(`update public.print_jobs set created_at = now() - interval '2 hours' where id = $1::uuid`, [UPLOADING])
    expect((await db.as<{ id: string }>(SERVICE, `select id::text from public.jobs_needing_cleanup(10)`)).map(r => r.id)).toContain(UPLOADING)
  })

  it('reports count old printed jobs as "no estimate" rather than guessing an amount', async () => {
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
    const r = await db.as<Record<string, number>>(user(OWNER), `select * from public.shop_daily_stats($1, $1)`, [today])
    expect(Number(r[0].estimated_paise)).toBe(0)
    expect(r[0].printed_without_price).toBe(2)
    expect(r[0].sides_printed).toBe(16) // 2 printed jobs x 4 pages x 2 copies
  })
})
