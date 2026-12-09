// POST /functions/v1/submit-job
// Body: { jobId, statusToken }
// Verifies the uploaded file really is a PDF within limits, counts its pages,
// and moves the job from 'uploading' to 'pending' so the shop sees it.
import { PDFDocument } from 'npm:pdf-lib@1.17.1'
import { isPdfMagic, MAX_PAGES, MAX_UPLOAD_BYTES } from '../_shared/jobRules.ts'
import { adminClient, errorResponse, json, preflight, readJson, sha256Hex } from '../_shared/http.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async req => {
  const early = preflight(req)
  if (early) return early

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
    .select('id, status, storage_path, status_token_hash')
    .eq('id', jobId)
    .maybeSingle()
  if (error) return errorResponse(500, 'Could not load job')
  if (!job || job.status_token_hash !== (await sha256Hex(statusToken))) {
    return errorResponse(404, 'Job not found')
  }
  if (job.status !== 'uploading') return json(200, { status: job.status })

  const reject = async (reason: string, status = 422) => {
    await admin.storage.from('jobs').remove([job.storage_path])
    await admin
      .from('print_jobs')
      .update({ status: 'rejected', reject_reason: reason, file_deleted_at: new Date().toISOString() })
      .eq('id', jobId)
    return errorResponse(status, reason)
  }

  const { data: file, error: dlErr } = await admin.storage.from('jobs').download(job.storage_path)
  if (dlErr || !file) return errorResponse(400, 'Upload not found. Please upload the file again.')

  if (file.size > MAX_UPLOAD_BYTES) return reject('File is too large')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!isPdfMagic(bytes)) return reject('File is not a valid PDF')

  let pageCount: number
  try {
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
    pageCount = pdf.getPageCount()
  } catch {
    return reject('PDF could not be read (damaged or unsupported)')
  }
  if (pageCount < 1) return reject('PDF has no pages')
  if (pageCount > MAX_PAGES) return reject(`PDF has more than ${MAX_PAGES} pages`)

  const { error: updErr } = await admin
    .from('print_jobs')
    .update({ status: 'pending', page_count: pageCount, size_bytes: bytes.length })
    .eq('id', jobId)
    .eq('status', 'uploading')
  if (updErr) return errorResponse(500, 'Could not submit job')

  return json(200, { status: 'pending', pageCount })
})
