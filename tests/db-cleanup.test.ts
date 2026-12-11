// Cleanup and retention integration tests (real migrations, in-memory Postgres).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SERVICE, TestDb, user } from './db/harness'

const OWNER = '00000000-0000-4000-8000-0000000000d1'
let db: TestDb
let n = 0

async function job(opts: { status: string; createdAgo?: string; updatedAgo?: string; expiresIn?: string; fileDeleted?: boolean; object?: boolean }) {
  n++
  const id = `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const path = `clean-shop/${id}.pdf`
  await db.admin(
    `insert into public.print_jobs (id, shop_id, customer_name, file_name, storage_path, status, status_token_hash, created_at, expires_at, file_deleted_at)
     values ($1::uuid, 'clean-shop', 'Asha', 'a.pdf', $2, $3::public.job_status, 'h',
             now() - $4::interval, now() + $5::interval, case when $6 then now() end)`,
    [id, path, opts.status, opts.createdAgo ?? '0 minutes', opts.expiresIn ?? '24 hours', opts.fileDeleted ?? false],
  )
  // The status trigger stamps updated_at; set it afterwards as superuser.
  if (opts.updatedAgo) {
    await db.admin(`alter table public.print_jobs disable trigger print_jobs_transition`)
    await db.admin(`update public.print_jobs set updated_at = now() - $2::interval where id = $1::uuid`, [id, opts.updatedAgo])
    await db.admin(`alter table public.print_jobs enable trigger print_jobs_transition`)
  }
  if (opts.object !== false) {
    await db.admin(`insert into storage.objects (bucket_id, name, created_at) values ('jobs', $1, now() - $2::interval)`, [path, opts.createdAgo ?? '0 minutes'])
  }
  return { id, path }
}
const due = async () => (await db.as<{ id: string }>(SERVICE, `select id from public.jobs_needing_cleanup(100)`)).map(r => r.id)
const health = async () => (await db.as<{ h: Record<string, number> }>(SERVICE, `select public.ops_health() h`))[0].h

beforeAll(async () => {
  db = await TestDb.create()
  await db.admin(`insert into auth.users (id) values ($1)`, [OWNER])
  await db.as(user(OWNER), `insert into public.shops (id, name) values ('clean-shop', 'Clean Shop')`)
}, 60_000)
afterAll(() => db.close())

describe('retention rules', () => {
  it('selects exactly the files whose retention is over', async () => {
    const printedOld = await job({ status: 'printed', updatedAgo: '11 minutes' })
    const printedNew = await job({ status: 'printed', updatedAgo: '2 minutes' })
    const pending = await job({ status: 'pending' })
    const expired = await job({ status: 'pending', createdAgo: '25 hours', expiresIn: '-1 hour' })
    const abandoned = await job({ status: 'uploading', createdAgo: '61 minutes' })
    const list = await due()
    expect(list).toEqual(expect.arrayContaining([printedOld.id, expired.id, abandoned.id]))
    expect(list).not.toContain(printedNew.id) // 10-minute reprint window
    expect(list).not.toContain(pending.id)
  })

  it('a failed delete is retried with backoff and shows up in ops health after 3 attempts', async () => {
    const f = await job({ status: 'rejected', updatedAgo: '1 hour' })
    expect(await due()).toContain(f.id)
    await db.as(SERVICE, `select public.record_cleanup_failure(array[$1::uuid], 'storage 503')`, [f.id])
    expect(await due()).not.toContain(f.id) // waiting for backoff
    await db.admin(`update public.print_jobs set cleanup_attempts = 3, cleanup_attempted_at = now() - interval '1 hour' where id = $1::uuid`, [f.id])
    expect(await due()).toContain(f.id) // retried later
    expect((await health()).cleanup_failing_files).toBeGreaterThanOrEqual(1)
    const row = (await db.admin(`select cleanup_error from public.print_jobs where id = $1::uuid`, [f.id]))[0]
    expect(row.cleanup_error).toBe('storage 503')
  })

  it('marking cleaned expires unfinished jobs, keeps finished statuses, and clears errors', async () => {
    const p = await job({ status: 'printing', createdAgo: '25 hours', expiresIn: '-1 hour' })
    const r = await job({ status: 'printed', updatedAgo: '1 hour' })
    await db.as(SERVICE, `select public.mark_jobs_cleaned(array[$1::uuid, $2::uuid])`, [p.id, r.id])
    const rows = await db.admin<{ id: string; status: string; gone: boolean }>(
      `select id, status::text, file_deleted_at is not null gone from public.print_jobs where id in ($1::uuid, $2::uuid) order by id`,
      [p.id, r.id],
    )
    expect(rows).toEqual([
      { id: p.id, status: 'expired', gone: true },
      { id: r.id, status: 'printed', gone: true },
    ])
    // Marking twice is harmless (does not move file_deleted_at).
    expect((await db.as<{ n: number }>(SERVICE, `select public.mark_jobs_cleaned(array[$1::uuid]) n`, [p.id]))[0].n).toBe(0)
  })

  it('finds orphaned objects: no job row, cleaned job, or past 25 hours', async () => {
    await db.admin(`insert into storage.objects (bucket_id, name, created_at) values ('jobs', 'clean-shop/no-row.pdf', now() - interval '1 hour')`)
    const cleaned = await job({ status: 'printed', fileDeleted: true, createdAgo: '1 hour' })
    const old = await job({ status: 'pending', createdAgo: '26 hours' })
    const fresh = await job({ status: 'pending' })
    await db.admin(`insert into storage.objects (bucket_id, name, created_at) values ('jobs', 'clean-shop/just-uploaded.pdf', now())`)
    const names = (await db.as<{ name: string }>(SERVICE, `select name from public.orphan_job_objects(100)`)).map(r => r.name)
    expect(names).toEqual(expect.arrayContaining(['clean-shop/no-row.pdf', cleaned.path, old.path]))
    expect(names).not.toContain(fresh.path)
    expect(names).not.toContain('clean-shop/just-uploaded.pdf') // upload in progress
    expect((await health()).stored_objects_past_retention).toBeGreaterThanOrEqual(1)
  })

  it('reports overdue files past the 24 h promise', async () => {
    const before = (await health()).overdue_files
    await job({ status: 'pending', createdAgo: '25 hours', expiresIn: '-1 hour' })
    expect((await health()).overdue_files).toBe(before + 1)
  })

  it('purges job metadata after 30 days and run logs after 90 days', async () => {
    const old = await job({ status: 'printed', createdAgo: '31 days', fileDeleted: true, object: false })
    const recent = await job({ status: 'printed', createdAgo: '29 days', fileDeleted: true, object: false })
    const notCleaned = await job({ status: 'printed', createdAgo: '31 days', object: false })
    await db.as(SERVICE, `insert into public.cleanup_runs (started_at) values (now() - interval '91 days'), (now())`)
    await db.as(SERVICE, `select public.purge_expired_metadata()`)
    const ids = (await db.admin<{ id: string }>(`select id from public.print_jobs`)).map(r => r.id)
    expect(ids).not.toContain(old.id)
    expect(ids).toContain(recent.id)
    expect(ids).toContain(notCleaned.id) // file not deleted yet: never purge the row that tracks it
    expect((await db.admin(`select count(*)::int n from public.cleanup_runs`))[0].n).toBe(1)
  })

  it('ops health reports the last successful cleanup run', async () => {
    await db.as(SERVICE, `insert into public.cleanup_runs (finished_at) values (now())`)
    expect((await health()).last_cleanup_finished_at).toBeTruthy()
  })
})
