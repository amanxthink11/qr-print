// GET or POST /functions/v1/ops-health   (header: x-ops-secret)
//
// For an external uptime monitor (Better Stack, UptimeRobot, Healthchecks ...)
// every 5-15 minutes. Returns 200 when retention and billing processing are
// on track, 503 with the failing checks otherwise. Counts only: no customer
// data, file names or ids.
//
// It also catches the case the cleanup function cannot report itself: cron
// not running at all (project paused, pg_net timing out, function down).
import { adminClient, errorResponse, json, requestLogger, timingSafeEqual } from '../_shared/http.ts'

const SECRET = Deno.env.get('OPS_HEALTH_SECRET') ?? ''
const CLEANUP_STALE_MIN = Number(Deno.env.get('CLEANUP_STALE_MINUTES') ?? 40)

Deno.serve(async req => {
  const log = requestLogger('ops-health', req)
  if (req.method !== 'GET' && req.method !== 'POST') return errorResponse(405, 'Method not allowed')
  if (!SECRET || !timingSafeEqual(req.headers.get('x-ops-secret') ?? '', SECRET)) {
    return errorResponse(401, 'Unauthorized')
  }

  const { data, error } = await adminClient().rpc('ops_health')
  if (error) {
    await log.alert('health_query_failed', 'ops_health() failed', { code: error.code })
    return json(503, { ok: false, failing: ['database'] })
  }
  const h = data as Record<string, number | string | null>
  const failing: string[] = []
  const last = h.last_cleanup_finished_at ? Date.parse(String(h.last_cleanup_finished_at)) : 0
  if (Date.now() - last > CLEANUP_STALE_MIN * 60_000) failing.push('cleanup_not_running')
  if (Number(h.overdue_files) > 0) failing.push('overdue_files')
  if (Number(h.stored_objects_past_retention) > 0) failing.push('stored_objects_past_retention')
  if (Number(h.cleanup_failing_files) > 0) failing.push('cleanup_failing_files')
  if (Number(h.billing_unprocessed) > 0) failing.push('billing_unprocessed')

  if (failing.length) log.warn('health.failing', { failing })
  return json(failing.length ? 503 : 200, { ok: failing.length === 0, failing, checks: h })
})
