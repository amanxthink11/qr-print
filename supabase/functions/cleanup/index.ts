// POST /functions/v1/cleanup   (header: x-cleanup-secret)
// Called by pg_cron every 10 minutes (see supabase/cron.sql.example).
//
// Deletes document files whose retention is over, verifies nothing is left
// behind, and records every run in public.cleanup_runs:
//   * a batch the Storage API refuses is retried file by file, so one bad
//     file cannot block the others; failures are counted per file and
//     retried with backoff (jobs_needing_cleanup)
//   * objects that should not exist any more (orphans, silently failed
//     deletes, anything past 25 h) are removed too
//   * job metadata older than 30 days is purged on every run
//   * if retention is at risk (overdue files, repeated failures) an alert
//     is sent to ALERT_WEBHOOK_URL
// File names and customer data are never logged: only counts and job ids.
import { adminClient, errorResponse, json, requestLogger, timingSafeEqual } from '../_shared/http.ts'

const SECRET = Deno.env.get('CLEANUP_SECRET') ?? ''
const BATCH = 200
const MAX_ROUNDS = 10

type Row = { id: string; storage_path: string }

Deno.serve(async req => {
  const log = requestLogger('cleanup', req)
  if (req.method !== 'POST') return errorResponse(405, 'Method not allowed')
  if (!SECRET || !timingSafeEqual(req.headers.get('x-cleanup-secret') ?? '', SECRET)) {
    log.warn('cleanup.unauthorized')
    return errorResponse(401, 'Unauthorized')
  }

  const admin = adminClient()
  const bucket = admin.storage.from('jobs')
  const { data: run } = await admin.from('cleanup_runs').insert({}).select('id').single()
  let cleaned = 0
  let failed = 0
  let orphans = 0
  let runError: string | null = null

  /** Deletes paths; returns the subset that failed. */
  async function removeAll(rows: Row[]): Promise<{ ok: Row[]; bad: Row[]; error?: string }> {
    const { error } = await bucket.remove(rows.map(r => r.storage_path))
    if (!error) return { ok: rows, bad: [] }
    // Isolate the failing file(s).
    const ok: Row[] = []
    const bad: Row[] = []
    for (const r of rows) {
      const { error: e } = await bucket.remove([r.storage_path])
      ;(e ? bad : ok).push(r)
    }
    return { ok, bad, error: error.message }
  }

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const { data, error } = await admin.rpc('jobs_needing_cleanup', { p_limit: BATCH })
      if (error) throw new Error(`list failed: ${error.message}`)
      const rows = (data ?? []) as Row[]
      if (rows.length === 0) break

      const { ok, bad, error: rmErr } = await removeAll(rows)
      if (ok.length) {
        const { data: n, error: markErr } = await admin.rpc('mark_jobs_cleaned', { p_ids: ok.map(r => r.id) })
        if (markErr) throw new Error(`mark failed: ${markErr.message}`)
        cleaned += (n as number) ?? 0
      }
      if (bad.length) {
        failed += bad.length
        await admin.rpc('record_cleanup_failure', {
          p_ids: bad.map(r => r.id),
          p_error: (rmErr ?? 'storage remove failed').slice(0, 300),
        })
        log.warn('cleanup.files_failed', { count: bad.length, job_ids: bad.slice(0, 20).map(r => r.id) })
      }
      if (rows.length < BATCH) break
    }

    // Verification pass: anything still stored that should not be.
    const { data: orphanRows, error: orphanErr } = await admin.rpc('orphan_job_objects', { p_limit: 500 })
    if (orphanErr) throw new Error(`orphan scan failed: ${orphanErr.message}`)
    const names = ((orphanRows ?? []) as { name: string }[]).map(o => o.name)
    if (names.length) {
      const { data: removed, error } = await bucket.remove(names)
      if (error) log.warn('cleanup.orphans_failed', { count: names.length })
      else orphans = removed?.length ?? names.length
    }

    await admin.rpc('purge_expired_metadata')
  } catch (e) {
    runError = (e as Error).message.slice(0, 300)
  }

  if (run?.id) {
    await admin
      .from('cleanup_runs')
      .update({ finished_at: new Date().toISOString(), cleaned, failed, orphans_removed: orphans, error: runError })
      .eq('id', run.id)
  }

  const { data: health } = await admin.rpc('ops_health')
  const h = (health ?? {}) as Record<string, number>
  const summary = { cleaned, failed, orphans_removed: orphans, overdue_files: h.overdue_files, cleanup_failing_files: h.cleanup_failing_files }

  if (runError) {
    await log.alert('cleanup_failed', `Cleanup run failed: ${runError}`, summary)
    return json(500, { ok: false, ...summary })
  }
  if ((h.overdue_files ?? 0) > 0 || (h.cleanup_failing_files ?? 0) > 0 || (h.stored_objects_past_retention ?? 0) > 0) {
    await log.alert('retention_at_risk', 'Some documents are past their deletion deadline', {
      ...summary,
      stored_objects_past_retention: h.stored_objects_past_retention,
    })
  } else {
    log.info('cleanup.done', summary)
  }
  return json(200, { ok: true, ...summary })
})
