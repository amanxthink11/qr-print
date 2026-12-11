// POST /functions/v1/billing-webhook   (called by Razorpay)
//
// 1. Verifies X-Razorpay-Signature (HMAC-SHA256 of the raw body, webhook secret).
// 2. Normalises the event and keeps only ids, statuses and amounts (no e-mail,
//    phone or card data is stored).
// 3. Calls apply_billing_event(), which records AND applies the event in ONE
//    database transaction:
//      - duplicate delivery            -> no-op ("duplicate")
//      - older than the last applied   -> recorded, no change ("stale")
//      - plan update fails             -> nothing is recorded as processed,
//                                         we answer 500 and Razorpay retries.
//    So a recorded event can never permanently skip a failed update.
//
// Razorpay dashboard -> Webhooks: URL https://<ref>.supabase.co/functions/v1/billing-webhook
// Events: subscription.activated, .charged, .resumed, .cancelled, .completed, .halted, .paused
// Secret: RAZORPAY_WEBHOOK_SECRET
import { parseWebhook, SUBSCRIPTION_EVENTS, verifySignature } from '../_shared/billing.ts'
import { adminClient, errorResponse, json, requestLogger } from '../_shared/http.ts'

const SECRET = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? ''

Deno.serve(async req => {
  const log = requestLogger('billing-webhook', req)
  if (req.method !== 'POST') return errorResponse(405, 'Method not allowed')
  if (!SECRET) {
    log.warn('webhook.not_configured')
    return errorResponse(503, 'Webhook not configured')
  }

  const raw = await req.text()
  if (!(await verifySignature(SECRET, raw, req.headers.get('x-razorpay-signature')))) {
    log.warn('webhook.bad_signature', { bytes: raw.length })
    return errorResponse(401, 'Bad signature')
  }

  const parsed = parseWebhook(raw, req.headers.get('x-razorpay-event-id'))
  if (!parsed.ok) {
    log.warn('webhook.invalid', { status: parsed.status, reason: parsed.error })
    return errorResponse(parsed.status, parsed.error)
  }
  const ev = parsed.value
  const ctx = { event_id: ev.eventId, event: ev.event, subscription_id: ev.subscriptionId }

  if (!SUBSCRIPTION_EVENTS.has(ev.event)) {
    // Acknowledge so Razorpay stops retrying; nothing to apply.
    log.info('webhook.ignored', ctx)
    return json(200, { ok: true, ignored: 'event' })
  }

  const admin = adminClient()
  const { data, error } = await admin.rpc('apply_billing_event', {
    p_event_id: ev.eventId,
    p_event: ev.event,
    p_subscription_id: ev.subscriptionId,
    p_customer_id: ev.customerId,
    p_period_end: ev.periodEnd,
    p_event_at: ev.eventAt,
    p_payload: ev.minimal,
  })

  if (error) {
    // Make the failure visible (separate transaction), then let Razorpay retry.
    await admin
      .rpc('record_billing_failure', { p_event_id: ev.eventId, p_event: ev.event, p_error: error.message })
      .then(() => {}, () => {})
    await log.alert('billing_apply_failed', `Could not apply ${ev.event}; Razorpay will retry`, {
      ...ctx,
      code: error.code,
    })
    return errorResponse(500, 'Could not apply event')
  }

  const outcome = data as string
  if (outcome === 'unknown_subscription') log.warn('webhook.unknown_subscription', ctx)
  else log.info('webhook.processed', { ...ctx, outcome })
  return json(200, { ok: true, outcome })
})
