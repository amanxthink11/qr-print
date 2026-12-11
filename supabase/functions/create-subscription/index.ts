// POST /functions/v1/create-subscription   (Authorization: Bearer <shop owner JWT>)
// Body: { interval: 'monthly' | 'yearly' }
// Creates a Razorpay subscription for the caller's shop and returns its
// hosted checkout link (UPI AutoPay / cards). The plan is only switched to Pro
// by billing-webhook once Razorpay confirms payment, never here.
//
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET,
//          RAZORPAY_PLAN_MONTHLY, RAZORPAY_PLAN_YEARLY (plan ids from the Razorpay dashboard)
import { adminClient, errorResponse, json, readJson, requestUser, serve } from '../_shared/http.ts'

const KEY_ID = Deno.env.get('RAZORPAY_KEY_ID') ?? ''
const KEY_SECRET = Deno.env.get('RAZORPAY_KEY_SECRET') ?? ''
const PLANS: Record<string, { id: string; totalCount: number }> = {
  monthly: { id: Deno.env.get('RAZORPAY_PLAN_MONTHLY') ?? '', totalCount: 120 },
  yearly: { id: Deno.env.get('RAZORPAY_PLAN_YEARLY') ?? '', totalCount: 10 },
}

serve('create-subscription', async (req, log) => {
  const body = await readJson(req)
  const interval = body?.interval
  if (interval !== 'monthly' && interval !== 'yearly') return errorResponse(400, 'Choose monthly or yearly')

  const plan = PLANS[interval]
  if (!KEY_ID || !KEY_SECRET || !plan.id) {
    return errorResponse(503, 'Online payments are not set up yet. Please contact support to upgrade.')
  }

  const admin = adminClient()
  const user = await requestUser(req, admin)
  if (!user) return errorResponse(401, 'Please sign in again')

  const { data: shop, error } = await admin
    .from('shops')
    .select('id, name, plan, plan_expires_at')
    .eq('owner_id', user.id)
    .maybeSingle()
  if (error) return errorResponse(500, 'Could not load your shop')
  if (!shop) return errorResponse(404, 'Create your shop first')
  const activePro = shop.plan === 'pro' && (!shop.plan_expires_at || new Date(shop.plan_expires_at) > new Date())
  if (activePro) return errorResponse(409, 'Your shop is already on Pro')

  const res = await fetch('https://api.razorpay.com/v1/subscriptions', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${KEY_ID}:${KEY_SECRET}`),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      plan_id: plan.id,
      total_count: plan.totalCount,
      quantity: 1,
      customer_notify: 1,
      notes: { shop_id: shop.id, shop_name: shop.name.slice(0, 200), interval },
    }),
  })
  if (!res.ok) {
    await log.alert('razorpay_create_failed', 'Razorpay subscription creation failed', { http_status: res.status, shop_id: shop.id })
    return errorResponse(502, 'Payment provider error. Please try again.')
  }
  const sub = (await res.json()) as { id: string; short_url: string }

  const { error: updErr } = await admin
    .from('shops')
    .update({ razorpay_subscription_id: sub.id })
    .eq('id', shop.id)
  if (updErr) return errorResponse(500, 'Could not save subscription')

  log.info('subscription.created', { shop_id: shop.id, subscription_id: sub.id, interval })
  return json(200, { url: sub.short_url })
})
