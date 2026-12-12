// POST /functions/v1/create-job
// Body: { shopId, customerName, fileName, sizeBytes, options }
// Creates a job in status 'uploading' and returns a one-time signed upload URL.
// The customer then uploads the PDF and calls submit-job.
import {
  cleanCustomerName,
  cleanFileName,
  isValidShopId,
  MAX_UPLOAD_BYTES,
  parsePageRanges,
  parsePrintOptions,
  PLAN_LIMITS,
} from '../_shared/jobRules.ts'
import {
  adminClient,
  clientIp,
  errorResponse,
  ipHash,
  ipHashKey,
  json,
  randomToken,
  readJson,
  serve,
  sha256Hex,
} from '../_shared/http.ts'

const IP_JOBS_PER_10_MIN = Number(Deno.env.get('IP_JOBS_PER_10_MIN') ?? 15)
const SHOP_MAX_OPEN_JOBS = Number(Deno.env.get('SHOP_MAX_OPEN_JOBS') ?? 200)
const SHOP_JOBS_PER_10_MIN = Number(Deno.env.get('SHOP_JOBS_PER_10_MIN') ?? 60)

serve('create-job', async (req, log) => {
  const body = await readJson(req)
  if (!body) return errorResponse(400, 'Invalid JSON body')

  if (!isValidShopId(body.shopId)) return errorResponse(400, 'Invalid shop')
  const shopId = body.shopId

  const name = cleanCustomerName(body.customerName)
  if (!name.ok) return errorResponse(400, name.error)

  const opts = parsePrintOptions(body.options)
  if (!opts.ok) return errorResponse(400, opts.error)

  // Optional page selection; checked against the real page count in submit-job.
  const ranges = parsePageRanges(body.pageRanges)
  if (!ranges.ok) return errorResponse(400, ranges.error)

  const size = body.sizeBytes
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
    return errorResponse(413, `File must be smaller than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`)
  }

  const admin = adminClient()

  const { data: shop, error: shopErr } = await admin
    .from('shops')
    .select('id, accepting_jobs, plan, plan_expires_at')
    .eq('id', shopId)
    .maybeSingle()
  if (shopErr) return errorResponse(500, 'Could not look up shop')
  if (!shop) return errorResponse(404, 'Shop not found')
  if (!shop.accepting_jobs) return errorResponse(409, 'This shop is not accepting jobs right now')

  // Monthly plan quota (server-side; the same count the owner sees).
  const isPro = shop.plan === 'pro' && (!shop.plan_expires_at || new Date(shop.plan_expires_at) > new Date())
  const limit = PLAN_LIMITS[isPro ? 'pro' : 'free']
  const { data: used, error: usedErr } = await admin.rpc('shop_jobs_this_month', { p_shop_id: shopId })
  if (usedErr) return errorResponse(500, 'Quota check failed')
  if ((used as number) >= limit) {
    return errorResponse(
      402,
      isPro
        ? 'This shop has reached its monthly fair-use limit. Please ask at the counter.'
        : 'This shop has used all free uploads for this month. Please ask the shopkeeper to upgrade to Pro.',
    )
  }

  // Rate limits, enforced on the server (a client cannot bypass these).
  const ipKey = await ipHash(clientIp(req), ipHashKey())
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  const { count: ipCount, error: ipErr } = await admin
    .from('print_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('client_ip_hash', ipKey)
    .gte('created_at', since)
  if (ipErr) return errorResponse(500, 'Rate limit check failed')
  if ((ipCount ?? 0) >= IP_JOBS_PER_10_MIN) {
    log.warn('ratelimit.ip', { shop_id: shopId })
    return errorResponse(429, 'Too many uploads from this network. Please wait a few minutes.')
  }

  // Per-shop burst limit: does not depend on the client IP, which can be
  // shared (carrier NAT) or influenced by proxies.
  const { count: shopRecent, error: shopRecentErr } = await admin
    .from('print_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('shop_id', shopId)
    .gte('created_at', since)
  if (shopRecentErr) return errorResponse(500, 'Rate limit check failed')
  if ((shopRecent ?? 0) >= SHOP_JOBS_PER_10_MIN) {
    log.warn('ratelimit.shop', { shop_id: shopId })
    return errorResponse(429, 'This shop is receiving many uploads right now. Please try again in a few minutes.')
  }

  const { count: openCount, error: openErr } = await admin
    .from('print_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('shop_id', shopId)
    .in('status', ['uploading', 'pending'])
  if (openErr) return errorResponse(500, 'Queue check failed')
  if ((openCount ?? 0) >= SHOP_MAX_OPEN_JOBS) {
    return errorResponse(429, 'This shop\'s queue is full. Please try again later.')
  }

  const jobId = crypto.randomUUID()
  const statusToken = randomToken()
  const storagePath = `${shopId}/${jobId}.pdf`

  const { error: insertErr } = await admin.from('print_jobs').insert({
    id: jobId,
    shop_id: shopId,
    customer_name: name.value,
    file_name: cleanFileName(body.fileName),
    storage_path: storagePath,
    size_bytes: size,
    ...opts.value,
    page_ranges: ranges.value,
    status: 'uploading',
    status_token_hash: await sha256Hex(statusToken),
    client_ip_hash: ipKey,
  })
  if (insertErr) return errorResponse(500, 'Could not create job')

  const { data: signed, error: signErr } = await admin.storage
    .from('jobs')
    .createSignedUploadUrl(storagePath)
  if (signErr || !signed) {
    await admin.from('print_jobs').delete().eq('id', jobId)
    return errorResponse(500, 'Could not prepare upload')
  }

  log.info('job.created', { shop_id: shopId, job_id: jobId, size_bytes: size })
  return json(200, {
    jobId,
    statusToken,
    uploadPath: storagePath,
    uploadToken: signed.token,
  })
})
