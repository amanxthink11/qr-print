// Failure-path tests for the desktop print lifecycle (apps/desktop/src/lib/printFlow.ts).
// Printing, downloads and the server are all mocked.
import { describe, expect, it, vi } from 'vitest'
import {
  canAutoPrint,
  Journal,
  needsStatusSync,
  runPrint,
  toFailure,
  viewOf,
  type FlowDeps,
  type JobLike,
  type PrintOutcome,
  type Storage,
} from '../apps/desktop/src/lib/printFlow.ts'

const memory = (): Storage & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

const job = (over: Partial<JobLike> = {}): JobLike => ({
  id: 'job-1',
  status: 'pending',
  copies: 2,
  color: false,
  duplex: true,
  paper: 'A4',
  orientation: 'portrait',
  customer_name: 'Asha',
  file_name: 'notes.pdf',
  ...over,
})

const opts = { printer: 'HP', copies: 2, color: false, duplex: true, paper: 'A4' as const, orientation: 'portrait' as const }
const sent: PrintOutcome = { stage: 'spoolerCompleted', detail: 'done', warnings: [] }

function deps(over: Partial<FlowDeps> = {}) {
  const status = new Map<string, JobLike['status']>([['job-1', 'pending']])
  const d: FlowDeps & { status: typeof status; printed: number } = {
    status,
    printed: 0,
    journal: new Journal(memory()),
    claim: vi.fn(async (id: string) => {
      if (status.get(id) !== 'pending') return false
      status.set(id, 'printing')
      return true
    }),
    setStatus: vi.fn(async (id, from, to) => {
      if (status.get(id) !== from) return false
      status.set(id, to)
      return true
    }),
    download: vi.fn(async () => new TextEncoder().encode('%PDF-1.7')),
    print: vi.fn(async () => {
      d.printed++
      return sent
    }),
    ...over,
  }
  return d
}

describe('successful print', () => {
  it('claims, prints once, marks printed, and only claims "sent to the printer"', async () => {
    const d = deps()
    const r = await runPrint(d, job(), opts)
    expect(r).toEqual({ result: 'sent', outcome: sent, statusSynced: true })
    expect(d.status.get('job-1')).toBe('printed')
    expect(d.printed).toBe(1)
    expect(viewOf(job({ status: 'printed' }), d.journal.get('job-1'), false)).toBe('sent')
    expect(d.print).toHaveBeenCalledWith(expect.any(Uint8Array), expect.objectContaining({ printer: 'HP', jobName: 'Asha - notes.pdf' }))
  })

  it('only a person can mark it physically confirmed', async () => {
    const d = deps()
    await runPrint(d, job(), opts)
    d.journal.confirm('job-1')
    expect(viewOf(job({ status: 'printed' }), d.journal.get('job-1'), false)).toBe('confirmed')
  })
})

describe('concurrency', () => {
  it('does not print a job another PC already claimed', async () => {
    const d = deps()
    d.status.set('job-1', 'printing')
    expect(await runPrint(d, job(), opts)).toEqual({ result: 'taken' })
    expect(d.print).not.toHaveBeenCalled()
  })

  it('two simultaneous clicks print only once', async () => {
    const d = deps()
    const [a, b] = await Promise.all([runPrint(d, job(), opts), runPrint(d, job(), opts)])
    expect([a.result, b.result].sort()).toEqual(['sent', 'taken'])
    expect(d.printed).toBe(1)
  })

  it('shows a job claimed elsewhere as printing elsewhere', () => {
    expect(viewOf(job({ status: 'printing' }), undefined, false)).toBe('printingElsewhere')
  })
})

describe('definite failures (nothing reached the printer)', () => {
  it('failed download goes back to the queue and is safe to retry', async () => {
    const d = deps({ download: vi.fn(async () => Promise.reject(new Error('expired link'))) })
    const r = await runPrint(d, job(), opts)
    expect(r).toMatchObject({ result: 'failed', failure: { kind: 'definite', code: 'download_failed' } })
    expect(d.status.get('job-1')).toBe('pending')
    expect(d.print).not.toHaveBeenCalled()
    expect(viewOf(job(), d.journal.get('job-1'), false)).toBe('retrySafe')
  })

  it('printer missing/offline before sending goes back to the queue', async () => {
    const d = deps({ print: vi.fn(async () => Promise.reject({ kind: 'definite', code: 'printer_not_ready', message: 'offline' })) })
    const r = await runPrint(d, job(), opts)
    expect(r).toMatchObject({ result: 'failed', failure: { kind: 'definite' } })
    expect(d.status.get('job-1')).toBe('pending')
  })

  it('is never printed automatically again after a failure (no loops)', async () => {
    const d = deps({ print: vi.fn(async () => Promise.reject({ kind: 'definite', code: 'x', message: 'x' })) })
    await runPrint(d, job(), opts)
    expect(canAutoPrint(job(), d.journal.get('job-1'), false)).toBe(false)
  })

  it('server unreachable while claiming: nothing printed', async () => {
    const d = deps({ claim: vi.fn(async () => Promise.reject(new Error('offline'))) })
    expect(await runPrint(d, job(), opts)).toMatchObject({ result: 'failed', failure: { kind: 'definite', code: 'claim_failed' } })
    expect(d.print).not.toHaveBeenCalled()
  })
})

describe('uncertain failures (may have printed)', () => {
  for (const [name, err] of [
    ['timeout', { kind: 'uncertain', code: 'timeout', message: 'timed out' }],
    ['paper jam mid-job', { kind: 'uncertain', code: 'printer_error', message: 'Paper jam' }],
    ['helper crash', { kind: 'uncertain', code: 'submit_failed', message: 'exit 1' }],
    ['unknown error from the bridge', new Error('IPC died')],
  ] as const) {
    it(`${name}: stays claimed, needs a person, never auto-printed`, async () => {
      const d = deps({ print: vi.fn(async () => Promise.reject(err)) })
      const r = await runPrint(d, job(), opts)
      expect(r).toMatchObject({ result: 'failed', failure: { kind: 'uncertain' } })
      expect(d.status.get('job-1')).toBe('printing') // other PCs won't take it
      expect(viewOf(job({ status: 'printing' }), d.journal.get('job-1'), false)).toBe('needsAttention')
      expect(canAutoPrint(job({ status: 'printing' }), d.journal.get('job-1'), false)).toBe(false)
    })
  }

  it('explicit retry after confirmation prints again without re-claiming', async () => {
    const d = deps({ print: vi.fn(async () => Promise.reject({ kind: 'uncertain', code: 'timeout', message: 't' })) })
    await runPrint(d, job(), opts)
    d.print = vi.fn(async () => sent)
    const r = await runPrint(d, job({ status: 'printing' }), opts, 'retryClaimed')
    expect(r.result).toBe('sent')
    expect(d.claim).toHaveBeenCalledTimes(1)
    expect(d.status.get('job-1')).toBe('printed')
    expect(d.journal.get('job-1')!.attempts).toHaveLength(2)
  })

  it('still waiting in the Windows queue: stays claimed, not marked printed', async () => {
    const queued: PrintOutcome = { stage: 'queued', detail: 'waiting', warnings: [] }
    const d = deps({ print: vi.fn(async () => queued) })
    expect(await runPrint(d, job(), opts)).toEqual({ result: 'queued', outcome: queued })
    expect(d.status.get('job-1')).toBe('printing')
    expect(viewOf(job({ status: 'printing' }), d.journal.get('job-1'), false)).toBe('waitingInQueue')
  })
})

describe('crash recovery', () => {
  it('a print that started but never finished becomes "interrupted" after restart', () => {
    const store = memory()
    const before = new Journal(store)
    before.start('job-1', 'HP') // app dies here
    const after = new Journal(store)
    expect(after.recoverInterrupted()).toEqual(['job-1'])
    expect(after.last('job-1')!.state).toBe('interrupted')
    expect(viewOf(job({ status: 'printing' }), after.get('job-1'), false)).toBe('needsAttention')
    expect(canAutoPrint(job(), after.get('job-1'), false)).toBe(false)
  })

  it('survives a corrupted journal', () => {
    const store = memory()
    store.setItem('printmonk.desk.printJournal', '{not json')
    expect(() => new Journal(store)).not.toThrow()
  })

  it('forgets entries older than 3 days', () => {
    const store = memory()
    let now = 1_000_000_000_000
    const j = new Journal(store, () => now)
    j.start('old', 'HP')
    j.finish('old', 'spooled')
    now += 4 * 24 * 3600_000
    expect(new Journal(store, () => now).get('old')).toBeUndefined()
  })
})

describe('status sync after a network drop', () => {
  it('a job sent to the printer whose status update failed is synced later, not reprinted', async () => {
    const d = deps()
    d.setStatus = vi.fn(async () => Promise.reject(new Error('network')))
    const r = await runPrint(d, job(), opts)
    expect(r).toMatchObject({ result: 'sent', statusSynced: false })
    expect(d.printed).toBe(1)
    expect(needsStatusSync(job({ status: 'printing' }), d.journal.get('job-1'), false)).toBe(true)
    expect(canAutoPrint(job({ status: 'printing' }), d.journal.get('job-1'), false)).toBe(false)
  })
})

describe('reprint', () => {
  it('reprints a printed job without touching its status', async () => {
    const d = deps()
    d.status.set('job-1', 'printed')
    const r = await runPrint(d, job({ status: 'printed' }), opts, 'reprint')
    expect(r.result).toBe('sent')
    expect(d.claim).not.toHaveBeenCalled()
    expect(d.setStatus).not.toHaveBeenCalled()
  })

  it('explains when the file is already deleted', async () => {
    const d = deps({ download: vi.fn(async () => Promise.reject(new Error('404'))) })
    d.status.set('job-1', 'printed')
    const r = await runPrint(d, job({ status: 'printed' }), opts, 'reprint')
    expect(r).toMatchObject({ result: 'failed', failure: { message: expect.stringContaining('upload it again') } })
    expect(d.status.get('job-1')).toBe('printed')
  })
})

describe('auto-print and error normalisation', () => {
  it('auto-prints only fresh pending jobs', () => {
    expect(canAutoPrint(job(), undefined, false)).toBe(true)
    expect(canAutoPrint(job(), undefined, true)).toBe(false)
    expect(canAutoPrint(job({ status: 'printing' }), undefined, false)).toBe(false)
  })

  it('treats anything unrecognised as uncertain', () => {
    expect(toFailure('boom').kind).toBe('uncertain')
    expect(toFailure({ kind: 'weird', message: 'x' }).kind).toBe('uncertain')
    expect(toFailure({ kind: 'definite', code: 'c', message: 'm' })).toEqual({ kind: 'definite', code: 'c', message: 'm' })
  })
})
