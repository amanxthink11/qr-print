import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { TestDb } from './db/harness'

const root = join(__dirname, '..')
const PHASE4 = join(root, 'supabase', 'migrations', '20261213000000_phase4_billing_cleanup_ops.sql')
const DOWN = join(root, 'supabase', 'rollback', '20261213000000_down.sql')

it('all migrations apply on a fresh database', async () => {
  const db = await TestDb.create()
  const rows = await db.admin<{ n: number }>(`select count(*)::int n from pg_proc where proname = 'apply_billing_event'`)
  expect(rows[0].n).toBe(1)
  await db.close()
}, 60_000)

it('the Phase 4 rollback restores the previous schema without losing shop, job or billing data, and can be re-applied', async () => {
  const db = await TestDb.create()
  await db.admin(`insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000e1')`)
  await db.admin(`insert into public.shops (id, owner_id, name, plan) values ('keep-shop', '00000000-0000-4000-8000-0000000000e1', 'Keep', 'pro')`)
  await db.admin(`insert into public.print_jobs (shop_id, customer_name, file_name, storage_path, status, status_token_hash)
                  values ('keep-shop', 'Asha', 'a.pdf', 'keep-shop/a.pdf', 'pending', 'h')`)
  await db.admin(`insert into public.billing_events (event_id, event, payload) values ('evt_keep', 'subscription.activated', '{}')`)

  await db.pg.exec(readFileSync(DOWN, 'utf8'))

  const cols = await db.admin<{ column_name: string }>(
    `select column_name from information_schema.columns where table_schema = 'public' and column_name in ('billing_event_at', 'cleanup_attempts', 'processed_at')`,
  )
  expect(cols).toEqual([])
  expect(await db.admin(`select 1 from pg_proc where proname in ('apply_billing_event', 'ops_health', 'orphan_job_objects')`)).toEqual([])
  expect((await db.admin(`select plan from public.shops where id = 'keep-shop'`))[0].plan).toBe('pro')
  expect((await db.admin(`select count(*)::int n from public.print_jobs`))[0].n).toBe(1)
  expect((await db.admin(`select count(*)::int n from public.billing_events`))[0].n).toBe(1)
  // Original cleanup functions still work after rollback.
  await db.admin(`select * from public.jobs_needing_cleanup(10)`)
  await db.admin(`select public.mark_jobs_cleaned(array[]::uuid[])`)

  await db.pg.exec(readFileSync(PHASE4, 'utf8'))
  expect((await db.admin(`select count(*)::int n from pg_proc where proname = 'apply_billing_event'`))[0].n).toBe(1)
  await db.close()
}, 60_000)
