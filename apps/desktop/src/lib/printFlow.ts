// Print lifecycle on the desktop side (Phase 3). Pure TypeScript with injected
// dependencies, so every failure path is unit-tested with mocked printing
// (tests/print-flow.test.ts). No React, Supabase or Tauri imports here.
//
// Rules:
// 1. Only a job that has NEVER been attempted on this PC may print automatically.
// 2. "definite" failures (nothing reached the printer) go back to the queue
//    and can be retried with one click.
// 3. "uncertain" failures (pages may have printed: timeout, crash, printer
//    error mid-job, app closed while printing) stay claimed as `printing`, so no
//    PC prints them automatically. A person decides: retry (with an explicit
//    "may print twice" confirmation), mark as printed, or reject.
// 4. Success is reported as "sent to the printer" (spooler accepted/finished).
//    Only a person can confirm that paper actually came out.
// 5. Database statuses are unchanged: pending / printing / printed / rejected.

import type { Orientation, PaperSize } from '@rules'

export type Stage = 'spooled' | 'spoolerCompleted' | 'queued'
export interface PrintOutcome {
  stage: Stage
  detail: string
  warnings: string[]
}
export interface PrintFailure {
  kind: 'definite' | 'uncertain'
  code: string
  message: string
}

export type AttemptState =
  | 'started'
  | 'spooled'
  | 'spoolerCompleted'
  | 'queued'
  | 'failedDefinite'
  | 'failedUncertain'
  | 'interrupted'

export interface Attempt {
  at: number
  printer: string
  state: AttemptState
  detail?: string
}
export interface JournalEntry {
  jobId: string
  attempts: Attempt[]
  confirmedAt?: number
}

export interface Storage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const JOURNAL_KEY = 'printmonk.desk.printJournal'
const KEEP_MS = 3 * 24 * 3600_000

/** Persistent per-PC record of print attempts. Written BEFORE printing starts,
 * so a crash mid-print leaves evidence ("started" with no result). */
export class Journal {
  private entries: Record<string, JournalEntry>
  constructor(
    private storage: Storage,
    private now: () => number = Date.now,
  ) {
    let parsed: Record<string, JournalEntry> = {}
    try {
      parsed = JSON.parse(storage.getItem(JOURNAL_KEY) ?? '{}')
    } catch {
      parsed = {}
    }
    const cutoff = this.now() - KEEP_MS
    this.entries = Object.fromEntries(
      Object.entries(parsed).filter(([, e]) => e && Array.isArray(e.attempts) && (e.attempts.at(-1)?.at ?? 0) > cutoff),
    )
  }

  private save() {
    try {
      this.storage.setItem(JOURNAL_KEY, JSON.stringify(this.entries))
    } catch {
      // storage full / unavailable: printing still works, crash evidence is lost
    }
  }

  get(jobId: string): JournalEntry | undefined {
    return this.entries[jobId]
  }

  last(jobId: string): Attempt | undefined {
    return this.entries[jobId]?.attempts.at(-1)
  }

  start(jobId: string, printer: string) {
    const e = (this.entries[jobId] ??= { jobId, attempts: [] })
    e.attempts.push({ at: this.now(), printer, state: 'started' })
    this.save()
  }

  finish(jobId: string, state: Exclude<AttemptState, 'started'>, detail?: string) {
    const last = this.entries[jobId]?.attempts.at(-1)
    if (!last) return
    last.state = state
    last.detail = detail
    this.save()
  }

  confirm(jobId: string) {
    const e = (this.entries[jobId] ??= { jobId, attempts: [] })
    e.confirmedAt = this.now()
    this.save()
  }

  /** After a crash: attempts that started but never finished become "interrupted". */
  recoverInterrupted(): string[] {
    const ids: string[] = []
    for (const e of Object.values(this.entries)) {
      const last = e.attempts.at(-1)
      if (last?.state === 'started') {
        last.state = 'interrupted'
        last.detail = 'The app closed while this job was printing. Check the printer before printing it again.'
        ids.push(e.jobId)
      }
    }
    if (ids.length) this.save()
    return ids
  }
}

export interface JobLike {
  id: string
  status: 'uploading' | 'pending' | 'printing' | 'printed' | 'rejected' | 'expired'
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
  orientation: Orientation
  customer_name: string
  file_name: string
}

export type JobView =
  | 'ready' // pending, never attempted here
  | 'retrySafe' // pending, last attempt failed before reaching the printer
  | 'printingHere' // a print is running on this PC right now
  | 'printingElsewhere' // claimed by another PC (no attempt recorded here)
  | 'needsAttention' // may or may not have printed: a person must decide
  | 'waitingInQueue' // handed to Windows but still waiting in its print queue
  | 'sent' // printed status, not confirmed by a person
  | 'confirmed' // a person confirmed the paper came out
  | 'rejected'
  | 'other'

const UNCERTAIN: AttemptState[] = ['failedUncertain', 'interrupted']

export function viewOf(job: JobLike, entry: JournalEntry | undefined, inFlight: boolean): JobView {
  const last = entry?.attempts.at(-1)
  if (inFlight) return 'printingHere'
  switch (job.status) {
    case 'pending':
      if (last && UNCERTAIN.includes(last.state)) return 'needsAttention'
      return last?.state === 'failedDefinite' ? 'retrySafe' : 'ready'
    case 'printing':
      if (!last) return 'printingElsewhere'
      if (last.state === 'queued') return 'waitingInQueue'
      if (last.state === 'spooled' || last.state === 'spoolerCompleted') return 'sent' // status sync pending
      return 'needsAttention'
    case 'printed':
      if (last && UNCERTAIN.includes(last.state)) return 'needsAttention' // a reprint went wrong
      return entry?.confirmedAt ? 'confirmed' : 'sent'
    case 'rejected':
      return 'rejected'
    default:
      return 'other'
  }
}

/** Rule 1: never auto-print anything this PC has already tried. */
export function canAutoPrint(job: JobLike, entry: JournalEntry | undefined, inFlight: boolean): boolean {
  return job.status === 'pending' && !inFlight && (entry?.attempts.length ?? 0) === 0
}

export interface PrintRequestOptions {
  printer: string
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
  orientation: Orientation
  force?: boolean
  /** Closed page ranges such as "1-3,5"; omitted = all pages. */
  pages?: string
}

export interface FlowDeps {
  /** pending -> printing, only if still pending. false = someone else has it. */
  claim(jobId: string): Promise<boolean>
  /** Guarded status change (only applies if the job is still `from`). */
  setStatus(jobId: string, from: JobLike['status'], to: JobLike['status']): Promise<boolean>
  download(job: JobLike): Promise<Uint8Array>
  print(pdf: Uint8Array, req: PrintRequestOptions & { jobName: string }): Promise<PrintOutcome>
  journal: Journal
}

export type FlowResult =
  | { result: 'taken' }
  | { result: 'sent'; outcome: PrintOutcome; statusSynced: boolean }
  | { result: 'queued'; outcome: PrintOutcome }
  | { result: 'failed'; failure: PrintFailure }

/** Normalises anything thrown by the print bridge. Unknown errors are treated
 * as uncertain: we cannot prove nothing was printed. */
export function toFailure(e: unknown): PrintFailure {
  if (e && typeof e === 'object' && 'kind' in e && 'message' in e) {
    const f = e as Partial<PrintFailure>
    if (f.kind === 'definite' || f.kind === 'uncertain') {
      return { kind: f.kind, code: String(f.code ?? 'unknown'), message: String(f.message) }
    }
  }
  return { kind: 'uncertain', code: 'unknown', message: e instanceof Error ? e.message : String(e) }
}

/**
 * Runs one print.
 * - mode 'new': claim a pending job first (normal Print / auto-print / safe retry).
 * - mode 'retryClaimed': the job is already `printing` and owned here
 *   (retry after an uncertain failure, the caller has confirmed with the user).
 * - mode 'reprint': the job is already `printed`; status is left alone.
 */
export async function runPrint(
  deps: FlowDeps,
  job: JobLike,
  options: PrintRequestOptions,
  mode: 'new' | 'retryClaimed' | 'reprint' = 'new',
): Promise<FlowResult> {
  const { journal } = deps
  if (mode === 'new') {
    let claimed: boolean
    try {
      claimed = await deps.claim(job.id)
    } catch (e) {
      return { result: 'failed', failure: { kind: 'definite', code: 'claim_failed', message: `Could not reach the server: ${toFailure(e).message}` } }
    }
    if (!claimed) return { result: 'taken' }
  }

  journal.start(job.id, options.printer)

  const backToQueue = async () => {
    if (mode !== 'reprint') await deps.setStatus(job.id, 'printing', 'pending').catch(() => false)
  }

  let pdf: Uint8Array
  try {
    pdf = await deps.download(job)
  } catch (e) {
    const failure: PrintFailure = {
      kind: 'definite',
      code: 'download_failed',
      message:
        mode === 'reprint'
          ? 'The file has already been deleted after printing. Ask the customer to upload it again.'
          : `Could not download the document: ${toFailure(e).message}`,
    }
    journal.finish(job.id, 'failedDefinite', failure.message)
    await backToQueue()
    return { result: 'failed', failure }
  }

  let outcome: PrintOutcome
  try {
    outcome = await deps.print(pdf, { ...options, jobName: `${job.customer_name} - ${job.file_name}` })
  } catch (e) {
    const failure = toFailure(e)
    if (failure.kind === 'definite') {
      journal.finish(job.id, 'failedDefinite', failure.message)
      await backToQueue()
    } else {
      // Stays `printing`: no PC will pick it up automatically.
      journal.finish(job.id, 'failedUncertain', failure.message)
    }
    return { result: 'failed', failure }
  }

  journal.finish(job.id, outcome.stage, outcome.detail)
  if (outcome.stage === 'queued') return { result: 'queued', outcome }
  if (mode === 'reprint') return { result: 'sent', outcome, statusSynced: true }
  const statusSynced = await deps.setStatus(job.id, 'printing', 'printed').catch(() => false)
  return { result: 'sent', outcome, statusSynced }
}

/** Jobs whose print was handed to the spooler here but whose `printed` status
 * never reached the server (network drop). Safe to sync: no printing involved. */
export function needsStatusSync(job: JobLike, entry: JournalEntry | undefined, inFlight: boolean): boolean {
  const last = entry?.attempts.at(-1)
  return !inFlight && job.status === 'printing' && (last?.state === 'spooled' || last?.state === 'spoolerCompleted')
}

export const STAGE_TEXT: Record<Stage, string> = {
  spooled: 'Sent to the printer',
  spoolerCompleted: 'Printer queue finished sending',
  queued: 'Waiting in the printer queue',
}
