// POST /functions/v1/submit-job
// Body: { jobId, statusToken }
// Verifies the uploaded file is a structurally sound PDF within limits,
// counts its pages, and moves the job from 'uploading' to 'pending' so the
// shop sees it. Anything rejected is deleted from storage at once.
import { PDFDocument } from 'npm:pdf-lib@1.17.1'
import { estimateCharge, MAX_UPLOAD_BYTES, pricingFromShop, resolvePageRanges, type PaperSize } from '../_shared/jobRules.ts'
import { checkPages, scanPdf } from '../_shared/pdfCheck.ts'
import { adminClient, errorResponse, json, readJson, serve, sha256Hex, timingSafeEqual } from '../_shared/http.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

serve('submit-job', async (req, log) => {
  const body = await readJson(req)
  if (!body) return errorResponse(400, 'Invalid JSON body')
  const { jobId, statusToken } = body
  if (typeof jobId !== 'string' || !UUID_RE.test(jobId)) return errorResponse(400, 'Invalid job')
  if (typeof statusToken !== 'string' || statusToken.length < 20 || statusToken.length > 200) {
    return errorResponse(400, 'Invalid token')
  }

  const admin = adminClient()
  const { data: job, error } = await admin
    .from('print_jobs')
    .select('id, shop_id, status, storage_path, status_token_hash, page_ranges, copies, color, duplex, paper')
    .eq('id', jobId)
    .maybeSingle()
  if (error) return errorResponse(500, 'Could not load job')
  // Same answer for "no such job" and "wrong token": nothing to probe.
  if (!job || !timingSafeEqual(job.status_token_hash, await sha256Hex(statusToken))) {
    return errorResponse(404, 'Job not found')
  }
  if (job.status !== 'uploading') return json(200, { status: job.status })

  const ctx = { job_id: jobId, shop_id: job.shop_id }
  const reject = async (reason: string, status = 422) => {
    await admin.storage.from('jobs').remove([job.storage_path])
    await admin
      .from('print_jobs')
      .update({ status: 'rejected', reject_reason: reason, file_deleted_at: new Date().toISOString() })
      .eq('id', jobId)
      .eq('status', 'uploading')
    log.info('job.rejected', { ...ctx, reason })
    return errorResponse(status, reason)
  }

  const { data: file, error: dlErr } = await admin.storage.from('jobs').download(job.storage_path)
  if (dlErr || !file) return errorResponse(400, 'Upload not found. Please upload the file again.')

  if (file.size > MAX_UPLOAD_BYTES) return reject('File is too large')
  const bytes = new Uint8Array(await file.arrayBuffer())

  const scan = scanPdf(bytes)
  if (!scan.ok) return reject(scan.error ?? 'File is not a valid PDF')

  let sizes: { width: number; height: number }[]
  try {
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false })
    sizes = pdf.getPages().map(p => p.getSize())
  } catch {
    return reject('PDF could not be read (damaged or unsupported)')
  }
  const pages = checkPages(sizes)
  if (!pages.ok) return reject(pages.error)

  const selection = resolvePageRanges(job.page_ranges, sizes.length)
  if (!selection.ok) return reject(selection.error)

  // Frozen estimate from the shop's prices right now (display + reports only;
  // what the customer actually paid is recorded by the shop).
  const { data: shop } = await admin
    .from('shops')
    .select('price_bw_paise, price_color_paise, price_bw_duplex_paise, price_color_duplex_paise, price_letter_extra_paise, price_legal_extra_paise')
    .eq('id', job.shop_id)
    .maybeSingle()
  const estimate = shop
    ? estimateCharge(
        { pages: selection.value.count, copies: job.copies, color: job.color, duplex: job.duplex, paper: job.paper as PaperSize },
        pricingFromShop(shop),
      )
    : null

  const { data: updated, error: updErr } = await admin
    .from('print_jobs')
    .update({
      status: 'pending',
      page_count: sizes.length,
      size_bytes: bytes.length,
      page_ranges: selection.value.ranges,
      selected_pages: selection.value.count,
      estimated_paise: estimate?.total ?? null,
    })
    .eq('id', jobId)
    .eq('status', 'uploading')
    .select('id')
  if (updErr) return errorResponse(500, 'Could not submit job')
  if (!updated?.length) return json(200, { status: 'pending' }) // a concurrent call already submitted it

  log.info('job.submitted', { ...ctx, pages: sizes.length, selected: selection.value.count, size_bytes: bytes.length, pdf: scan.version, flags: scan.flags })
  return json(200, { status: 'pending', pageCount: sizes.length })
})
