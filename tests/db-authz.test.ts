// Authorization integration tests: the real migrations, real RLS, real
// grants, in an in-memory Postgres. Two shops owned by different users.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ANON, SERVICE, sha256Hex, TestDb, user } from './db/harness'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const JOB_A = '10000000-0000-4000-8000-00000000000a'
const JOB_B = '10000000-0000-4000-8000-00000000000b'
const TOKEN_A = 'customer-secret-token-for-job-a-0123456789'

let db: TestDb

beforeAll(async () => {
  db = await TestDb.create()
  await db.admin(`insert into auth.users (id) values ($1), ($2)`, [A, B])
  // Owners create their own shops through RLS, like the desktop app does.
  await db.as(user(A), `insert into public.shops (id, name) values ('shop-a', 'Shop A')`)
  await db.as(user(B), `insert into public.shops (id, name) values ('shop-b', 'Shop B')`)
  const hashA = await sha256Hex(TOKEN_A)
  for (const [id, shop, hash] of [
    [JOB_A, 'shop-a', hashA],
    [JOB_B, 'shop-b', await sha256Hex('other-token-0123456789abcdef')],
  ]) {
    await db.as(
      SERVICE,
      `insert into public.print_jobs (id, shop_id, customer_name, file_name, storage_path, status, status_token_hash)
       values ($1::uuid, $2, 'Asha', 'notes.pdf', $2::text || '/' || $1::text || '.pdf', 'pending', $3)`,
      [id, shop, hash],
    )
    await db.admin(`insert into storage.objects (bucket_id, name) values ('jobs', $1::text || '/' || $2::text || '.pdf')`, [shop, id])
  }
}, 60_000)

afterAll(() => db.close())

describe('anonymous visitors (customers)', () => {
  it.each(['shops', 'print_jobs', 'billing_events', 'cleanup_runs'])('cannot read public.%s', async table => {
    const r = await db.tryAs(ANON, `select * from public.${table}`)
    expect(r.error).toMatch(/permission denied/)
  })

  it('cannot create jobs or shops directly', async () => {
    expect((await db.tryAs(ANON, `insert into public.print_jobs (shop_id, customer_name, file_name, storage_path, status_token_hash) values ('shop-a','x','x.pdf','shop-a/x.pdf','x')`)).error).toMatch(/permission denied/)
    expect((await db.tryAs(ANON, `insert into public.shops (id, name) values ('evil', 'Evil')`)).error).toMatch(/permission denied/)
  })

  it('can read the public shop card, without UPI details or billing ids', async () => {
    const rows = await db.as(ANON, `select * from public.shop_public('shop-a')`)
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]).sort()).toEqual(
      [
        'accepting_jobs', 'id', 'is_live', 'name', 'price_bw_paise', 'price_color_paise', 'upi_enabled',
        'price_bw_duplex_paise', 'price_color_duplex_paise', 'price_letter_extra_paise', 'price_legal_extra_paise',
      ].sort(),
    )
  })

  it('sees a job only with its exact secret token', async () => {
    expect(await db.as(ANON, `select * from public.job_status_public($1, $2)`, [JOB_A, TOKEN_A])).toHaveLength(1)
    expect(await db.as(ANON, `select * from public.job_status_public($1, $2)`, [JOB_A, TOKEN_A + 'x'])).toHaveLength(0)
    expect(await db.as(ANON, `select * from public.job_status_public($1, $2)`, [JOB_B, TOKEN_A])).toHaveLength(0)
    expect(await db.as(ANON, `select * from public.job_status_public($1, $2)`, [JOB_A, 'short'])).toHaveLength(0)
    expect(await db.as(ANON, `select * from public.job_status_public($1, null)`, [JOB_A])).toHaveLength(0)
  })

  it.each([
    `select public.shop_heartbeat()`,
    `select * from public.my_shop_billing()`,
    `select public.shop_jobs_this_month('shop-a')`,
    `select * from public.jobs_needing_cleanup(10)`,
    `select public.mark_jobs_cleaned(array[]::uuid[])`,
    `select public.ops_health()`,
    `select public.apply_billing_event('e','subscription.activated','sub',null,null,now(),'{}')`,
    `select public.record_billing_failure('e','x','y')`,
    `select * from public.orphan_job_objects(10)`,
    `select public.purge_expired_metadata()`,
  ])('cannot call privileged function: %s', async sql => {
    expect((await db.tryAs(ANON, sql)).error).toMatch(/permission denied/)
  })

  it('cannot read any stored document', async () => {
    expect(await db.as(ANON, `select name from storage.objects`)).toHaveLength(0)
  })
})

describe('tenant isolation between shop owners', () => {
  it('an owner sees only their own shop and jobs', async () => {
    expect((await db.as(user(A), `select id from public.shops`)).map(r => r.id)).toEqual(['shop-a'])
    expect((await db.as(user(A), `select id from public.print_jobs`)).map(r => r.id)).toEqual([JOB_A])
  })

  it("cannot change another shop's jobs (0 rows affected)", async () => {
    const rows = await db.as(user(A), `update public.print_jobs set status = 'printing' where id = $1 returning id`, [JOB_B])
    expect(rows).toHaveLength(0)
    expect((await db.admin(`select status from public.print_jobs where id = $1`, [JOB_B]))[0].status).toBe('pending')
  })

  it("cannot read or delete another shop's documents", async () => {
    expect((await db.as(user(A), `select name from storage.objects`)).map(r => r.name)).toEqual([`shop-a/${JOB_A}.pdf`])
    expect(await db.as(user(A), `delete from storage.objects where name like 'shop-b/%' returning name`)).toHaveLength(0)
  })

  it('cannot grant itself Pro or change billing fields', async () => {
    for (const set of [`plan = 'pro'`, `plan_expires_at = now() + interval '1 year'`, `razorpay_subscription_id = 'sub_x'`, `billing_event_at = now()`, `owner_id = '${B}'`, `id = 'renamed'`]) {
      expect((await db.tryAs(user(A), `update public.shops set ${set} where id = 'shop-a'`)).error).toMatch(/permission denied/)
    }
  })

  it('cannot create a second shop or a shop for someone else', async () => {
    expect((await db.tryAs(user(A), `insert into public.shops (id, name) values ('shop-a2', 'Second')`)).error).toBeTruthy()
  })

  it('cannot edit job contents, insert or delete jobs', async () => {
    expect((await db.tryAs(user(A), `update public.print_jobs set copies = 50 where id = $1`, [JOB_A])).error).toMatch(/permission denied/)
    expect((await db.tryAs(user(A), `update public.print_jobs set storage_path = 'shop-b/x.pdf' where id = $1`, [JOB_A])).error).toMatch(/permission denied/)
    expect((await db.tryAs(user(A), `delete from public.print_jobs where id = $1`, [JOB_A])).error).toMatch(/permission denied/)
  })

  it('only legal status transitions are allowed', async () => {
    expect((await db.tryAs(user(A), `update public.print_jobs set status = 'printed' where id = $1`, [JOB_A])).error).toMatch(/illegal job status change/)
    await db.as(user(A), `update public.print_jobs set status = 'printing' where id = $1`, [JOB_A])
    await db.as(user(A), `update public.print_jobs set status = 'printed' where id = $1`, [JOB_A])
    expect((await db.tryAs(user(A), `update public.print_jobs set status = 'pending' where id = $1`, [JOB_A])).error).toMatch(/illegal job status change/)
  })

  it('heartbeat and billing summary only touch the caller\'s shop', async () => {
    await db.as(user(A), `select public.shop_heartbeat()`)
    const seen = await db.admin<{ id: string; seen: boolean }>(`select id, last_seen_at is not null seen from public.shops order by id`)
    expect(seen).toEqual([{ id: 'shop-a', seen: true }, { id: 'shop-b', seen: false }])
    const billing = await db.as(user(A), `select * from public.my_shop_billing()`)
    expect(billing.map(r => r.shop_id)).toEqual(['shop-a'])
  })

  it('owners cannot read billing events, cleanup runs or ops health', async () => {
    expect((await db.tryAs(user(A), `select * from public.billing_events`)).error).toMatch(/permission denied/)
    expect((await db.tryAs(user(A), `select * from public.cleanup_runs`)).error).toMatch(/permission denied/)
    expect((await db.tryAs(user(A), `select public.ops_health()`)).error).toMatch(/permission denied/)
  })
})
