// POST /functions/v1/cleanup   (header: x-cleanup-secret)
// Called by pg_cron every 10 minutes (see supabase/cron.sql.example).
// Deletes files of printed/rejected/expired/abandoned jobs from storage and
// marks them cleaned. Storage objects must be removed through the Storage
// API, not with SQL, which is why this is a function and not a cron query.
import { adminClient, errorResponse, json, timingSafeEqual } from '../_shared/http.ts'

const SECRET = Deno.env.get('CLEANUP_SECRET') ?? ''

Deno.serve(async req => {
  if (req.method !== 'POST') return errorResponse(405, 'Method not allowed')
  if (!SECRET || !timingSafeEqual(req.headers.get('x-cleanup-secret') ?? '', SECRET)) {
    return errorResponse(401, 'Unauthorized')
  }

  const admin = adminClient()
  let cleaned = 0

  for (let round = 0; round < 10; round++) {
    const { data, error } = await admin.rpc('jobs_needing_cleanup', { p_limit: 200 })
    if (error) return errorResponse(500, `List failed: ${error.message}`)
    const rows = (data ?? []) as { id: string; storage_path: string }[]
    if (rows.length === 0) break

    const { error: rmErr } = await admin.storage.from('jobs').remove(rows.map(r => r.storage_path))
    if (rmErr) return errorResponse(500, `Storage remove failed: ${rmErr.message}`)

    const { data: n, error: markErr } = await admin.rpc('mark_jobs_cleaned', { p_ids: rows.map(r => r.id) })
    if (markErr) return errorResponse(500, `Mark failed: ${markErr.message}`)
    cleaned += (n as number) ?? 0
    if (rows.length < 200) break
  }

  return json(200, { cleaned })
})
