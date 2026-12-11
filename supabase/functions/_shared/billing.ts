// Razorpay webhook parsing (pure: Web Crypto only, no Deno or npm imports).
// The database function apply_billing_event() decides what an event does;
// this file only verifies, normalises and minimises it.
import { hmacSha256Hex, timingSafeEqual } from './crypto.ts'

export const SUBSCRIPTION_EVENTS = new Set([
  'subscription.activated',
  'subscription.charged',
  'subscription.resumed',
  'subscription.cancelled',
  'subscription.completed',
  'subscription.halted',
  'subscription.paused',
])

export const MAX_WEBHOOK_BYTES = 256 * 1024

export interface BillingEvent {
  eventId: string
  event: string
  subscriptionId: string | null
  customerId: string | null
  /** End of the paid period, ISO string, or null. */
  periodEnd: string | null
  /** When Razorpay created the event, ISO string (ordering key). */
  eventAt: string
  /** What is stored: ids, statuses and amounts only. No emails, phone numbers or card details. */
  minimal: Record<string, unknown>
}

export type ParseResult = { ok: true; value: BillingEvent } | { ok: false; status: number; error: string }

const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/
const asId = (v: unknown) => (typeof v === 'string' && ID_RE.test(v) ? v : null)
const asNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
const iso = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString()

export async function verifySignature(secret: string, raw: string, signature: string | null): Promise<boolean> {
  if (!secret || !signature) return false
  return timingSafeEqual(await hmacSha256Hex(secret, raw), signature.trim().toLowerCase())
}

/** Parses a verified webhook body. `headerEventId` is x-razorpay-event-id. */
export function parseWebhook(raw: string, headerEventId: string | null, now = Date.now()): ParseResult {
  if (raw.length > MAX_WEBHOOK_BYTES) return { ok: false, status: 413, error: 'Payload too large' }
  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    body = parsed
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON' }
  }

  const event = typeof body.event === 'string' ? body.event.slice(0, 80) : ''
  if (!event) return { ok: false, status: 400, error: 'Missing event' }

  const payload = (body.payload ?? {}) as Record<string, { entity?: Record<string, unknown> }>
  const sub = payload.subscription?.entity ?? {}
  const pay = payload.payment?.entity ?? {}

  const subscriptionId = asId(sub.id)
  const currentEnd = asNum(sub.current_end)
  const createdAt = asNum(body.created_at)

  const eventId =
    asId(headerEventId) ?? `${event}:${subscriptionId ?? '-'}:${currentEnd ?? '-'}:${createdAt ?? '-'}`

  const minimal: Record<string, unknown> = {
    event,
    created_at: createdAt,
    subscription: subscriptionId
      ? {
          id: subscriptionId,
          status: typeof sub.status === 'string' ? sub.status.slice(0, 40) : null,
          plan_id: asId(sub.plan_id),
          current_start: asNum(sub.current_start),
          current_end: currentEnd,
          paid_count: asNum(sub.paid_count),
        }
      : null,
    payment: asId(pay.id)
      ? {
          id: asId(pay.id),
          status: typeof pay.status === 'string' ? pay.status.slice(0, 40) : null,
          amount: asNum(pay.amount),
          currency: typeof pay.currency === 'string' ? pay.currency.slice(0, 3) : null,
          method: typeof pay.method === 'string' ? pay.method.slice(0, 20) : null,
        }
      : null,
  }

  return {
    ok: true,
    value: {
      eventId,
      event,
      subscriptionId,
      customerId: asId(sub.customer_id),
      periodEnd: currentEnd ? iso(currentEnd) : null,
      eventAt: createdAt ? iso(createdAt) : new Date(now).toISOString(),
      minimal,
    },
  }
}
