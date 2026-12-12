// Phase 5 database tests (real migrations, in-memory Postgres): payment
// states, daily stats, the SQL/TS sheet formula, rollups and rollback.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sheetsFor } from '../supabase/functions/_shared/jobRules.ts'
import { ANON, SERVICE, sha256Hex, TestDb, user } from './db/harness'

const A = '00000000-0000-4000-8000-0000000000f1'
const B = '00000000-0000-4000-8000-0000000000f2'
const TOKEN = 'customer-token-for-business-tests-0123456789'
let db: TestDb
let n = 0
// PGlite returns `date` as a JS Date (UTC midnight); Supabase returns 'YYYY-MM-DD'.
const dayOf = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10))

async function job(opts: {
  shop?: string
  status?: string
  pages?: number
  selected?: number | null
  copies?: number
  duplex?: boolean
  estimate?: number | null
  createdAt?: string
  fileDeleted?: boolean
}) {
  n++
  const id = `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const shop = opts.shop ?? 'biz-a'
  await db.admin(
    `insert into public.print_jobs (id, shop_id, customer_name, file_name, storage_path, status, status_token_hash,
        page_count, selected_pages, copies, duplex, estimated_paise, created_at, file_deleted_at)
     values ($1::uuid, $2, 'Asha', 'a.pdf', $2 || '/' || $1 || '.pdf', $3::public.job_status, $4, $5, $6, $7, $8, $9,
             coalesce($10::timestamptz, now()), case when $11 then now() end)`,
    [id, shop, opts.status ?? 'printed', await sha256Hex(TOKEN), opts.pages ?? 10, opts.selected ?? null, opts.copies ?? 1,
     opts.duplex ?? false, opts.estimate === undefined ? 500 : opts.estimate, opts.createdAt ?? null, opts.fileDeleted ?? false],
  )
  return id
}
const pay = async (id: string) =>
  (await db.admin<{ payment_status: string; payment_method: string | null; payment_amount_paise: number | null; confirmed: boolean; claimed: boolean }>(
    `select payment_status, payment_method, payment_amount_paise, payment_confirmed_at is not null confirmed, payment_claimed_at is not null claimed
       from public.print_jobs where id = $1::uuid`,
    [id],
  ))[0]

beforeAll(async () => {
  db = await TestDb.create()
  await db.admin(`insert into auth.users (id) values ($1), ($2)`, [A, B])
  await db.as(user(A), `insert into public.shops (id, name) values ('biz-a', 'Biz A')`)
  await db.as(user(B), `insert into public.shops (id, name) values ('biz-b', 'Biz B')`)
}, 60_000)
afterAll(() => db.close())

describe('payment states', () => {
  it('a new job is unpaid; the customer can report payment with the token only', async () => {
    const id = await job({ status: 'pending' })
    expect((await pay(id)).payment_status).toBe('unpaid')
    expect((await db.as<{ r: string | null }>(ANON, `select public.job_claim_payment($1, 'wrong-token-0123456789abcdef') r`, [id]))[0].r).toBeNull()
    expect((await pay(id)).payment_status).toBe('unpaid')
    expect((await db.as<{ r: string }>(ANON, `select public.job_claim_payment($1, $2) r`, [id, TOKEN]))[0].r).toBe('unverified')
    expect(await pay(id)).toMatchObject({ payment_status: 'unverified', claimed: true, confirmed: false })
    // Repeating the claim changes nothing.
    expect((await db.as<{ r: string }>(ANON, `select public.job_claim_payment($1, $2) r`, [id, TOKEN]))[0].r).toBe('unverified')
  })

  it('customers cannot claim payment on rejected or unfinished uploads', async () => {
    const rejected = await job({ status: 'rejected' })
    const uploading = await job({ status: 'uploading' })
    await db.as(ANON, `select public.job_claim_payment($1, $2)`, [rejected, TOKEN])
    await db.as(ANON, `select public.job_claim_payment($1, $2)`, [uploading, TOKEN])
    expect((await pay(rejected)).payment_status).toBe('unpaid')
    expect((await pay(uploading)).payment_status).toBe('unpaid')
  })

  it('the shop confirms payment; amount defaults to the estimate; undo clears it', async () => {
    const id = await job({ status: 'printed', estimate: 1250 })
    await db.as(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'upi' where id = $1`, [id])
    expect(await pay(id)).toMatchObject({ payment_status: 'paid', payment_method: 'upi', payment_amount_paise: 1250, confirmed: true })
    await db.as(user(A), `update public.print_jobs set payment_status = 'unpaid' where id = $1`, [id])
    expect(await pay(id)).toMatchObject({ payment_status: 'unpaid', payment_method: null, payment_amount_paise: null, confirmed: false })
  })

  it('the shop records the amount actually received, even if it differs from the estimate', async () => {
    const id = await job({ estimate: 1000 })
    await db.as(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'cash', payment_amount_paise = 800 where id = $1`, [id])
    expect(await pay(id)).toMatchObject({ payment_amount_paise: 800, payment_method: 'cash' })
  })

  it('paid needs a method, and an amount when there is no estimate', async () => {
    const noEstimate = await job({ estimate: null })
    expect((await db.tryAs(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'cash' where id = $1`, [noEstimate])).error).toMatch(/method and an amount/)
    const id = await job({})
    expect((await db.tryAs(user(A), `update public.print_jobs set payment_status = 'paid' where id = $1`, [id])).error).toMatch(/method and an amount/)
  })

  it('the shop cannot invent a customer claim, and cannot record payment before the upload finishes', async () => {
    const id = await job({})
    expect((await db.tryAs(user(A), `update public.print_jobs set payment_status = 'unverified' where id = $1`, [id])).error).toMatch(/only the customer/)
    const up = await job({ status: 'uploading' })
    expect((await db.tryAs(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'cash' where id = $1`, [up])).error).toMatch(/before the upload/)
  })

  it('the shop cannot set confirmation times, estimates or claims directly', async () => {
    const id = await job({})
    for (const set of [`payment_confirmed_at = now()`, `payment_claimed_at = now()`, `estimated_paise = 1`, `selected_pages = 1`, `page_ranges = '1'`]) {
      expect((await db.tryAs(user(A), `update public.print_jobs set ${set} where id = $1`, [id])).error, set).toMatch(/permission denied/)
    }
  })

  it("another shop's owner cannot change payment, and anon cannot update at all", async () => {
    const id = await job({ shop: 'biz-a' })
    expect(await db.as(user(B), `update public.print_jobs set payment_status = 'paid', payment_method = 'cash' where id = $1 returning id`, [id])).toHaveLength(0)
    expect((await db.tryAs(ANON, `update public.print_jobs set payment_status = 'paid' where id = $1`, [id])).error).toMatch(/permission denied/)
    expect((await pay(id)).payment_status).toBe('unpaid')
  })

  it('payment changes do not move updated_at (keeps the reprint window intact)', async () => {
    const id = await job({})
    const before = (await db.admin(`select updated_at from public.print_jobs where id = $1::uuid`, [id]))[0].updated_at
    await db.as(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'cash' where id = $1`, [id])
    const after = (await db.admin(`select updated_at from public.print_jobs where id = $1::uuid`, [id]))[0].updated_at
    expect(after).toEqual(before)
  })

  it('the customer status page sees payment state and the frozen estimate', async () => {
    const id = await job({ status: 'printed', estimate: 777 })
    const rows = await db.as(ANON, `select payment_status, estimated_paise from public.job_status_public($1, $2)`, [id, TOKEN])
    expect(rows[0]).toEqual({ payment_status: 'unpaid', estimated_paise: 777 })
  })
})

describe('sheet formula: SQL and TypeScript agree', () => {
  it('for every combination', async () => {
    const rows = await db.admin<{ p: number; c: number; d: boolean; s: number }>(
      `select p, c, d, public.job_sheets(p, c, d) s from generate_series(1, 31) p, unnest(array[1, 2, 3, 50]) c, unnest(array[false, true]) d`,
    )
    expect(rows.length).toBe(31 * 4 * 2)
    for (const r of rows) expect(r.s).toBe(sheetsFor(r.p, { copies: r.c, duplex: r.d }))
  })
})

describe('daily stats', () => {
  let stats: TestDb
  beforeAll(async () => {
    stats = await TestDb.create()
    await stats.admin(`insert into auth.users (id) values ($1), ($2)`, [A, B])
    await stats.as(user(A), `insert into public.shops (id, name) values ('biz-a', 'Biz A')`)
    await stats.as(user(B), `insert into public.shops (id, name) values ('biz-b', 'Biz B')`)
    db = stats // reuse the job() helper on the fresh database
    const day = `'2027-03-10 10:00+05:30'`
    // printed, 10 pages x2 copies duplex -> 20 sides, 10 sheets, est 3000, paid 2500
    const j1 = await job({ status: 'printed', pages: 10, copies: 2, duplex: true, estimate: 3000, createdAt: '2027-03-10T04:30:00Z' })
    await stats.as(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'upi', payment_amount_paise = 2500 where id = $1`, [j1])
    // printed with a page range: 3 of 20 pages, 1 copy -> 3 sides, 3 sheets, est 600, unpaid (customer claimed)
    const j2 = await job({ status: 'printed', pages: 20, selected: 3, estimate: 600, createdAt: '2027-03-10T05:00:00Z' })
    await stats.as(ANON, `select public.job_claim_payment($1, $2)`, [j2, TOKEN])
    // printed without a price
    await job({ status: 'printed', pages: 2, estimate: null, createdAt: '2027-03-10T06:00:00Z' })
    // rejected and pending: received but not printed
    await job({ status: 'rejected', createdAt: '2027-03-10T07:00:00Z' })
    await job({ status: 'pending', createdAt: '2027-03-10T08:00:00Z' })
    // 23:50 India time on the 10th counts on the 10th; 00:10 on the 11th counts on the 11th
    await job({ status: 'printed', pages: 1, estimate: 100, createdAt: '2027-03-10T18:20:00Z' })
    await job({ status: 'printed', pages: 1, estimate: 100, createdAt: '2027-03-10T18:40:00Z' })
    // another shop's job must never appear
    await job({ shop: 'biz-b', status: 'printed', estimate: 99999, createdAt: '2027-03-10T05:00:00Z' })
    void day
  }, 60_000)

  it('separates estimated charges from confirmed payments', async () => {
    const rows = await stats.as<Record<string, number | string>>(user(A), `select * from public.shop_daily_stats('2027-03-10', '2027-03-11')`)
    const d10 = rows.find(r => dayOf(r.day) === '2027-03-10')!
    expect(d10).toMatchObject({
      jobs_received: 6,
      jobs_printed: 4,
      jobs_rejected: 1,
      sides_printed: 20 + 3 + 2 + 1,
      sheets_printed: 10 + 3 + 2 + 1,
      printed_without_price: 1,
      paid_jobs: 1,
      unverified_jobs: 1,
    })
    expect(Number(d10.estimated_paise)).toBe(3000 + 600 + 100)
    expect(Number(d10.confirmed_paise)).toBe(2500)
    expect(Number(d10.outstanding_paise)).toBe(600 + 100)
    const d11 = rows.find(r => dayOf(r.day) === '2027-03-11')!
    expect(d11.jobs_printed).toBe(1)
  })

  it('each owner sees only their own shop; anon sees nothing', async () => {
    const b = await stats.as<Record<string, number>>(user(B), `select * from public.shop_daily_stats('2027-03-10', '2027-03-10')`)
    expect(Number(b[0].estimated_paise)).toBe(99999)
    expect((await stats.tryAs(ANON, `select * from public.shop_daily_stats('2027-03-10', '2027-03-10')`)).error).toMatch(/permission denied/)
    expect((await stats.tryAs(user(A), `select * from public.job_day_figures(null, '2027-03-10', '2027-03-10')`)).error).toMatch(/permission denied/)
    expect((await stats.tryAs(user(A), `select * from public.shop_daily_totals`)).error).toMatch(/permission denied/)
  })

  it('limits the date range', async () => {
    expect((await stats.tryAs(user(A), `select * from public.shop_daily_stats('2027-01-01', '2027-12-31')`)).error).toMatch(/1 to 92 days/)
    expect((await stats.tryAs(user(A), `select * from public.shop_daily_stats('2027-03-11', '2027-03-10')`)).error).toMatch(/1 to 92 days/)
  })

  it('purging 30-day-old job details keeps the daily figures (no names kept)', async () => {
    const old = '2026-01-05T06:00:00Z'
    const id = await job({ status: 'printed', pages: 4, copies: 2, estimate: 800, createdAt: old, fileDeleted: true })
    await stats.as(user(A), `update public.print_jobs set payment_status = 'paid', payment_method = 'cash' where id = $1`, [id])
    const before = await stats.as<Record<string, number>>(user(A), `select * from public.shop_daily_stats('2026-01-05', '2026-01-05')`)
    await stats.as(SERVICE, `select public.purge_expired_metadata()`)
    expect(await stats.admin(`select 1 from public.print_jobs where id = $1::uuid`, [id])).toEqual([])
    const after = await stats.as<Record<string, number>>(user(A), `select * from public.shop_daily_stats('2026-01-05', '2026-01-05')`)
    expect(after).toEqual(before)
    expect(Number(after[0].confirmed_paise)).toBe(800)
    const cols = await stats.admin<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'shop_daily_totals'`)
    expect(cols.map(c => c.column_name)).not.toContain('customer_name')
    // Purging again does not double count.
    await stats.as(SERVICE, `select public.purge_expired_metadata()`)
    expect(await stats.as(user(A), `select * from public.shop_daily_stats('2026-01-05', '2026-01-05')`)).toEqual(before)
  })
})

describe('Phase 5 rollback', () => {
  it('restores the Phase 4 schema without losing shops or jobs, and can be re-applied', async () => {
    const r = await TestDb.create()
    await r.admin(`insert into auth.users (id) values ($1)`, [A])
    await r.admin(`insert into public.shops (id, owner_id, name, plan) values ('keep', $1, 'Keep', 'pro')`, [A])
    await r.admin(`insert into public.print_jobs (shop_id, customer_name, file_name, storage_path, status, status_token_hash, payment_status, payment_method, payment_amount_paise, payment_confirmed_at)
                   values ('keep', 'Asha', 'a.pdf', 'keep/a.pdf', 'printed', 'h', 'paid', 'cash', 100, now())`)
    await r.pg.exec(readFileSync(join(__dirname, '..', 'supabase', 'rollback', '20261214000000_down.sql'), 'utf8'))
    expect(await r.admin(`select column_name from information_schema.columns where column_name in ('payment_status', 'estimated_paise', 'price_bw_duplex_paise')`)).toEqual([])
    expect((await r.admin(`select plan from public.shops where id = 'keep'`))[0].plan).toBe('pro')
    expect((await r.admin(`select count(*)::int n from public.print_jobs`))[0].n).toBe(1)
    expect(await r.as(ANON, `select * from public.shop_public('keep')`)).toHaveLength(1)
    await r.pg.exec(readFileSync(join(__dirname, '..', 'supabase', 'migrations', '20261214000000_phase5_business.sql'), 'utf8'))
    expect((await r.admin(`select count(*)::int n from pg_proc where proname = 'shop_daily_stats'`))[0].n).toBe(1)
    await r.close()
  }, 60_000)
})
