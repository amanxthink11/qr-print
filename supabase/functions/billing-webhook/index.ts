// POST /functions/v1/billing-webhook   (called by Razorpay)
// Verifies X-Razorpay-Signature (HMAC-SHA256 of the raw body with the webhook
// secret), records the event once (idempotent on x-razorpay-event-id) and
// updates the shop's plan.
//
// Razorpay dashboard -> Webhooks: URL https://<ref>.supabase.co/functions/v1/billing-webhook
// Events: subscription.activated, subscription.charged, subscription.resumed,
//         subscription.cancelled, subscription.completed, subscription.halted, subscription.paused
// Secret: RAZORPAY_WEBHOOK_SECRET
import { adminClient, errorResponse, hmacSha256Hex, json, timingSafeEqual } from '../_shared/http.ts'

const SECRET = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? ''
const GRACE_MS = 3 * 24 * 3600 * 1000 // keep Pro for 3 days if a renewal payment is late

const ACTIVATE = new Set(['subscription.activated', 'subscription.charged', 'subscription.resumed'])
const END = new Set(['subscription.cancelled', 'subscription.completed', 'subscription.halted', 'subscription.paused'])

interface SubscriptionEntity {
  id: string
  customer_id?: string | null
  current_end?: number | null
  status?: string
}

Deno.serve(async req => {
  if (req.method !== 'POST') return errorResponse(405, 'Method not allowed')
  if (!SECRET) return errorResponse(503, 'Webhook not configured')

  const raw = await req.text()
  const signature = req.headers.get('x-razorpay-signature') ?? ''
  if (!timingSafeEqual(await hmacSha256Hex(SECRET, raw), signature)) {
    return errorResponse(401, 'Bad signature')
  }

  let payload: { event?: string; payload?: { subscription?: { entity?: SubscriptionEntity } } }
  try {
    payload = JSON.parse(raw)
  } catch {
    return errorResponse(400, 'Invalid JSON')
  }
  const event = payload.event ?? ''
  const sub = payload.payload?.subscription?.entity
  const eventId = req.headers.get('x-razorpay-event-id') ?? `${event}:${sub?.id}:${sub?.current_end ?? ''}`

  const admin = adminClient()

  // Find the shop by the subscription id we stored at checkout. Notes are not
  // trusted for this: only a subscription this service created can upgrade a shop.
  let shopId: string | null = null
  if (sub?.id) {
    const { data } = await admin.from('shops').select('id').eq('razorpay_subscription_id', sub.id).maybeSingle()
    shopId = data?.id ?? null
  }

  const { error: logErr } = await admin
    .from('billing_events')
    .insert({ event_id: eventId, event, shop_id: shopId, payload })
  if (logErr) {
    if (logErr.code === '23505') return json(200, { ok: true, duplicate: true })
    return errorResponse(500, 'Could not record event')
  }

  if (!shopId || !sub) return json(200, { ok: true, ignored: 'unknown subscription' })

  const periodEnd = sub.current_end ? sub.current_end * 1000 : null
  let update: Record<string, unknown> | null = null
  if (ACTIVATE.has(event)) {
    update = {
      plan: 'pro',
      plan_expires_at: periodEnd ? new Date(periodEnd + GRACE_MS).toISOString() : null,
      razorpay_customer_id: sub.customer_id ?? null,
    }
  } else if (END.has(event)) {
    // Paid time is honoured: Pro stays until the end of the current period.
    update = { plan_expires_at: new Date(periodEnd ?? Date.now()).toISOString() }
  }

  if (update) {
    const { error } = await admin.from('shops').update(update).eq('id', shopId)
    if (error) return errorResponse(500, 'Could not update plan')
  }
  return json(200, { ok: true })
})
