// Customer workflow regression tests for the upload portal.
// The Supabase client module is replaced entirely (vi.mock), and vitest does
// not load .env, so these tests cannot reach the network or production.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  invoke: (..._args: unknown[]): Promise<unknown> => Promise.reject(new Error('invoke not mocked')),
  from: (..._args: unknown[]): unknown => {
    throw new Error('storage not mocked')
  },
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    // Stable objects, unlike the real client's per-access getters.
    functions: { invoke: (...a: unknown[]) => fake.invoke(...a) },
    storage: { from: (...a: unknown[]) => fake.from(...a) },
    rpc: () => Promise.reject(new Error('rpc not mocked')),
  }),
}))

import { submitPrintJob, supabase } from '../apps/web/src/lib/api.ts'
import { jobLink, recentJobs, rememberJob, saveName, savedName } from '../apps/web/src/lib/storage.ts'
import { DEFAULT_OPTIONS } from '../supabase/functions/_shared/jobRules.ts'

const pdf = new TextEncoder().encode('%PDF-1.7\n%test\n')
const input = { shopId: 'aman-singh', customerName: 'Asha', fileName: 'notes.pdf', pdf, options: { ...DEFAULT_OPTIONS, copies: 2 } }

function mockBackend(opts: { createError?: string; uploadError?: boolean; submitError?: string } = {}) {
  const calls: string[] = []
  const invoke = vi.fn(async (name: string, args?: { body?: unknown }) => {
    calls.push(`invoke:${name}`)
    if (name === 'create-job') {
      if (opts.createError) {
        return { data: null, error: { context: new Response(JSON.stringify({ error: opts.createError }), { status: 402 }) } } as never
      }
      expect(args?.body).toMatchObject({ shopId: 'aman-singh', customerName: 'Asha', fileName: 'notes.pdf', sizeBytes: pdf.byteLength, options: { copies: 2 } })
      return { data: { jobId: 'job-1', statusToken: 'tok-1', uploadPath: 'aman-singh/job-1.pdf', uploadToken: 'up-1' }, error: null } as never
    }
    if (name === 'submit-job') {
      if (opts.submitError) {
        return { data: null, error: { context: new Response(JSON.stringify({ error: opts.submitError }), { status: 422 }) } } as never
      }
      expect(args?.body).toEqual({ jobId: 'job-1', statusToken: 'tok-1' })
      return { data: { status: 'pending', pageCount: 1 }, error: null } as never
    }
    throw new Error(`unexpected function ${name}`)
  })
  fake.invoke = invoke as never
  const uploadToSignedUrl = vi.fn(async (path: string, token: string, blob: Blob) => {
    calls.push('upload')
    expect(path).toBe('aman-singh/job-1.pdf')
    expect(token).toBe('up-1')
    expect(blob.type).toBe('application/pdf')
    return opts.uploadError ? { data: null, error: new Error('network') } : { data: { path }, error: null }
  })
  fake.from = ((bucket: string) => {
    expect(bucket).toBe('jobs')
    return { uploadToSignedUrl }
  }) as never
  return { calls, invoke, uploadToSignedUrl }
}

describe('submitPrintJob (create → upload → submit)', () => {
  it('uses the mocked client, never a real one', () => {
    expect(typeof supabase.functions.invoke).toBe('function')
    expect(import.meta.env.VITE_SUPABASE_URL).toBeUndefined()
  })

  it('runs the three steps in order and returns the job and its secret token', async () => {
    const { calls } = mockBackend()
    const steps: string[] = []
    const job = await submitPrintJob(input, s => steps.push(s))
    expect(job).toEqual({ jobId: 'job-1', statusToken: 'tok-1' })
    expect(calls).toEqual(['invoke:create-job', 'upload', 'invoke:submit-job'])
    expect(steps).toEqual(['create', 'upload', 'verify'])
  })

  it('shows the server message when the shop cannot take the job (e.g. quota)', async () => {
    const { calls } = mockBackend({ createError: 'This shop has used all free uploads for this month.' })
    await expect(submitPrintJob(input, () => {})).rejects.toThrow('used all free uploads')
    expect(calls).toEqual(['invoke:create-job'])
  })

  it('stops after a failed upload and never submits', async () => {
    const { calls } = mockBackend({ uploadError: true })
    await expect(submitPrintJob(input, () => {})).rejects.toThrow(/Upload failed/)
    expect(calls).toEqual(['invoke:create-job', 'upload'])
  })

  it('surfaces the server rejection of an invalid file', async () => {
    mockBackend({ submitError: 'File is not a valid PDF' })
    await expect(submitPrintJob(input, () => {})).rejects.toThrow('File is not a valid PDF')
  })
})

describe('customer browser storage', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('remembers the customer name under the pre-rebrand key', () => {
    saveName('Asha')
    expect(store.get('qrprint.name')).toBe('Asha')
    expect(savedName()).toBe('Asha')
  })

  it('keeps the 10 most recent jobs from the last 24 hours, newest first, without duplicates', () => {
    const now = Date.now()
    store.set('qrprint.recentJobs', JSON.stringify([{ jobId: 'old', token: 't', fileName: 'a', shopName: 's', createdAt: now - 25 * 3600_000 }]))
    for (let i = 0; i < 12; i++) rememberJob({ jobId: `j${i}`, token: `t${i}`, fileName: `f${i}.pdf`, shopName: 'Shop', createdAt: now })
    rememberJob({ jobId: 'j11', token: 't11', fileName: 'f11.pdf', shopName: 'Shop', createdAt: now })
    const jobs = recentJobs()
    expect(jobs).toHaveLength(10)
    expect(jobs[0].jobId).toBe('j11')
    expect(jobs.map(j => j.jobId)).not.toContain('old')
    expect(new Set(jobs.map(j => j.jobId)).size).toBe(10)
  })

  it('builds status links with the token only in the #fragment', () => {
    expect(jobLink('job-1', 'tok-1')).toBe('/j/job-1#tok-1')
  })
})
