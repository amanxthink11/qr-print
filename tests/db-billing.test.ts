// Billing integration tests: apply_billing_event() in a real Postgres.
// Covers the Phase 4 bugs: a recorded event must never permanently skip a
// failed plan update, and duplicate / out-of-order deliveries are safe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { SERVICE, TestDb, user } from './db/harness'

const OWNER = '00000000-0000-4000-8000-0000000000c1'
const SUB = 'sub_TEST123'
const DAY = 86400_000
let db: TestDb

const at = (iso: string) => new Date(iso).toISOString()
const T1 = at('2027-01-01T00:00:00Z')
const T2 = at('2027-01-02T00:00:00Z')
const T3 = at('2027-01-03T00:00:00Z')
const END1 = at('2027-02-01T00:00:00Z')
const END2 = at('2027-03-01T00:00:00Z')

async function apply(eventId: string, event: string, eventAt: string, periodEnd: string | null, sub = SUB) {
  const rows = await db.as<{ r: string }>(
    SERVICE,
    `select public.apply_billing_event($1, $2, $3, 'cust_1', $4, $5, '{"minimal":true}'::jsonb) r`,
    [eventId, event, sub, periodEnd, eventAt],
  )
  return rows[0].r
}
const shop = async () =>
  (await db.admin<{ plan: string; plan_expires_at: Date | null; razorpay_customer_id: string | null; billing_event_at: Date | null }>(
    `select plan, plan_expires_at, razorpay_customer_id, billing_event_at from public.shops where id = 'billing-shop'`,
  ))[0]
const event = async (id: string) =>
  (await db.admin<{ processed_at: Date | null; outcome: string | null; attempts: number; error: string | null }>(
    `select processed_at, outcome, attempts, error from public.billing_events where event_id = $1`,
    [id],
  ))[0]
const plus3Days = (iso: string) => new Date(Date.parse(iso) + 3 * DAY).getTime()

beforeEach(async () => {
  db = await TestDb.create()
  await db.admin(`insert into auth.users (id) values ($1)`, [OWNER])
  await db.as(user(OWNER), `insert into public.shops (id, name) values ('billing-shop', 'Billing Shop')`)
  // create-subscription stores the id (service role) before checkout.
  await db.as(SERVICE, `update public.shops set razorpay_subscription_id = $1 where id = 'billing-shop'`, [SUB])
}, 60_000)

afterAll(() => db?.close())

describe('apply_billing_event', () => {
  it('activation upgrades the shop to Pro until period end + 3 days grace', async () => {
    expect(await apply('evt_1', 'subscription.activated', T1, END1)).toBe('applied')
    const s = await shop()
    expect(s.plan).toBe('pro')
    expect(s.plan_expires_at!.getTime()).toBe(plus3Days(END1))
    expect(s.razorpay_customer_id).toBe('cust_1')
    const e = await event('evt_1')
    expect(e.outcome).toBe('applied')
    expect(e.processed_at).not.toBeNull()
    const billing = await db.as(user(OWNER), `select plan, monthly_limit from public.my_shop_billing()`)
    expect(billing[0]).toEqual({ plan: 'pro', monthly_limit: 10000 })
  })

  it('a duplicate delivery changes nothing', async () => {
    await apply('evt_1', 'subscription.activated', T1, END1)
    await db.as(SERVICE, `update public.shops set plan_expires_at = now() where id = 'billing-shop'`)
    expect(await apply('evt_1', 'subscription.activated', T1, END1)).toBe('duplicate')
    expect((await shop()).plan_expires_at!.getTime()).toBeLessThan(plus3Days(END1))
    expect((await db.admin(`select count(*)::int n from public.billing_events`))[0].n).toBe(1)
  })

  it('REGRESSION: a failed plan update is not recorded as processed, and the retry applies it', async () => {
    // Make the shop update fail once, as a database error would.
    await db.admin(`create function public.fail_once() returns trigger language plpgsql as $$
      begin raise exception 'simulated outage'; end $$`)
    await db.admin(`create trigger fail_once before update on public.shops for each row execute function public.fail_once()`)

    const r = await db.tryAs(SERVICE, `select public.apply_billing_event('evt_9', 'subscription.charged', $1, 'cust_1', $2, $3, '{}')`, [SUB, END1, T1])
    expect(r.error).toMatch(/simulated outage/)
    // The whole transaction rolled back: no "processed" record hides the failure.
    expect(await event('evt_9')).toBeUndefined()
    // The webhook then logs the failure in its own transaction.
    await db.as(SERVICE, `select public.record_billing_failure('evt_9', 'subscription.charged', 'simulated outage')`)
    expect(await event('evt_9')).toMatchObject({ processed_at: null, error: 'simulated outage' })
    const health = (await db.as<{ h: Record<string, number> }>(SERVICE, `select public.ops_health() h`))[0].h
    expect(health.billing_errors_24h).toBe(1)

    // Razorpay retries after the outage.
    await db.admin(`drop trigger fail_once on public.shops`)
    expect(await apply('evt_9', 'subscription.charged', T1, END1)).toBe('applied')
    expect((await shop()).plan).toBe('pro')
    expect(await event('evt_9')).toMatchObject({ outcome: 'applied', attempts: 2, error: null })
    expect((await event('evt_9')).processed_at).not.toBeNull()
  })

  it('a legacy unprocessed event row is processed on retry instead of skipped', async () => {
    await db.as(SERVICE, `insert into public.billing_events (event_id, event, payload) values ('evt_old', 'subscription.activated', '{}')`)
    expect(await apply('evt_old', 'subscription.activated', T1, END1)).toBe('applied')
    expect((await shop()).plan).toBe('pro')
  })

  it('out of order: an older event arriving after a newer one changes nothing', async () => {
    await apply('evt_charged_feb', 'subscription.charged', T2, END2)
    expect(await apply('evt_activated_jan', 'subscription.activated', T1, END1)).toBe('stale')
    expect((await shop()).plan_expires_at!.getTime()).toBe(plus3Days(END2))
  })

  it('out of order: a late "charged" does not undo a newer cancellation', async () => {
    await apply('evt_a', 'subscription.activated', T1, END1)
    await apply('evt_cancel', 'subscription.cancelled', T3, END1)
    expect(await apply('evt_charged_late', 'subscription.charged', T2, END1)).toBe('stale')
    expect((await shop()).plan_expires_at!.toISOString()).toBe(END1)
  })

  it('cancellation keeps Pro until the end of the paid period', async () => {
    await apply('evt_a', 'subscription.activated', T1, END1)
    expect(await apply('evt_c', 'subscription.cancelled', T2, END1)).toBe('applied')
    const s = await shop()
    expect(s.plan).toBe('pro')
    expect(s.plan_expires_at!.toISOString()).toBe(END1)
  })

  it('renewal never shortens time already paid for', async () => {
    await apply('evt_a', 'subscription.charged', T1, END2)
    await apply('evt_b', 'subscription.charged', T2, END1) // newer event, earlier period end (e.g. plan change)
    expect((await shop()).plan_expires_at!.getTime()).toBe(plus3Days(END2))
  })

  it('events for a subscription this service did not create cannot upgrade any shop', async () => {
    expect(await apply('evt_x', 'subscription.activated', T1, END1, 'sub_SOMEONE_ELSE')).toBe('unknown_subscription')
    expect((await shop()).plan).toBe('free')
    expect((await event('evt_x')).processed_at).not.toBeNull()
  })

  it('unhandled event types are recorded and ignored', async () => {
    expect(await apply('evt_p', 'subscription.pending', T1, END1)).toBe('ignored_event')
    expect((await shop()).plan).toBe('free')
  })

  it('rejects an empty event id', async () => {
    expect((await db.tryAs(SERVICE, `select public.apply_billing_event('', 'subscription.activated', $1, null, null, now(), '{}')`, [SUB])).error).toMatch(/invalid event id/)
  })

  it('free plan entitlements are unchanged (100 jobs/month)', async () => {
    const billing = await db.as(user(OWNER), `select plan, monthly_limit from public.my_shop_billing()`)
    expect(billing[0]).toEqual({ plan: 'free', monthly_limit: 100 })
  })
})
