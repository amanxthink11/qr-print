import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  canAutoPrint,
  Journal,
  needsStatusSync,
  runPrint,
  viewOf,
  type FlowDeps,
  type FlowResult,
  type JobView,
  type PrintRequestOptions,
} from './printFlow'
import type { PaymentMethod, PaymentStatus } from '@rules'
import { printPdf } from './printing'
import { printerFor, type LocalSettings } from './settings'
import { supabase, type Job } from './supabase'

const VISIBLE_HOURS = 24

export interface JobMessage {
  tone: 'ok' | 'warn' | 'error' | 'info'
  text: string
}

export interface PrintOverrides {
  copies?: number
  color?: boolean
  duplex?: boolean
  paper?: Job['paper']
  orientation?: Job['orientation']
  printer?: string
  force?: boolean
  /** Closed ranges ("1-3,5"); null = all pages; undefined = the customer's choice. */
  pages?: string | null
}

export interface PaymentUpdate {
  status: PaymentStatus
  method?: PaymentMethod
  amountPaise?: number
}

export interface QueueApi {
  jobs: Job[]
  views: Record<string, JobView>
  loading: boolean
  error: string | null
  busy: ReadonlySet<string>
  messages: Readonly<Record<string, JobMessage>>
  lastResult: { jobId: string; text: string } | null
  print: (job: Job, o?: PrintOverrides) => Promise<void>
  /** Retry after an uncertain failure: the caller must have confirmed "may print twice". */
  retryUncertain: (job: Job, o?: PrintOverrides) => Promise<void>
  reprint: (job: Job, o?: PrintOverrides) => Promise<void>
  /** A person confirms the paper came out: marks printed and deletes the file now. */
  confirmPrinted: (job: Job) => Promise<void>
  reject: (job: Job, reason: string) => Promise<void>
  /** Put a job claimed by a crashed/other PC back in the queue. */
  requeue: (job: Job) => Promise<void>
  /** Shop records (or undoes) a payment it actually received. */
  setPayment: (job: Job, p: PaymentUpdate) => Promise<void>
  refresh: () => Promise<void>
}

async function removeFile(job: Job) {
  // Best effort: the cleanup function removes anything left behind.
  await supabase.storage.from('jobs').remove([job.storage_path]).catch(() => {})
}

function describe(r: FlowResult): JobMessage {
  switch (r.result) {
    case 'taken':
      return { tone: 'info', text: 'Another PC is already printing this job.' }
    case 'sent': {
      const warn = r.outcome.warnings.length ? ` Printer warning: ${r.outcome.warnings.join(', ')}.` : ''
      const sync = r.statusSynced ? '' : ' (status will update when the connection is back)'
      return {
        tone: r.outcome.warnings.length ? 'warn' : 'ok',
        text: `${r.outcome.detail}${warn} Check that the pages came out, then press "Confirm printed".${sync}`,
      }
    }
    case 'queued':
      return { tone: 'warn', text: r.outcome.detail }
    case 'failed':
      return {
        tone: r.failure.kind === 'definite' ? 'error' : 'warn',
        text: r.failure.kind === 'definite' ? `${r.failure.message} Nothing was printed; it is safe to try again.` : r.failure.message,
      }
  }
}

/**
 * The shop's live queue: Realtime + periodic refresh, honest print outcomes,
 * crash recovery and duplicate protection (see printFlow.ts for the rules).
 */
export function useJobQueue(shopId: string, settings: LocalSettings, onNewJob: () => void): QueueApi {
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [messages, setMessages] = useState<Record<string, JobMessage>>({})
  const [lastResult, setLastResult] = useState<{ jobId: string; text: string } | null>(null)
  const [journalVersion, setJournalVersion] = useState(0)

  const journal = useMemo(() => new Journal(window.localStorage), [])
  const inFlight = useRef(new Set<string>())
  const knownIds = useRef<Set<string> | null>(null)
  const recovered = useRef(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const onNewJobRef = useRef(onNewJob)
  onNewJobRef.current = onNewJob

  // Crash recovery runs once, before anything can auto-print.
  if (!recovered.current) {
    recovered.current = true
    journal.recoverInterrupted()
  }

  const refresh = useCallback(async () => {
    const since = new Date(Date.now() - VISIBLE_HOURS * 3600_000).toISOString()
    const { data, error } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('shop_id', shopId)
      .in('status', ['pending', 'printing', 'printed', 'rejected'])
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(300)
    setLoading(false)
    if (error) {
      setError(error.message)
      return
    }
    setError(null)
    const rows = (data ?? []) as Job[]
    if (knownIds.current && rows.some(j => j.status === 'pending' && !knownIds.current!.has(j.id))) onNewJobRef.current()
    knownIds.current = new Set(rows.map(j => j.id))
    setJobs(rows)
  }, [shopId])

  useEffect(() => {
    void refresh()
    let debounce: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(debounce)
      debounce = setTimeout(() => void refresh(), 250)
    }
    const channel = supabase
      .channel(`jobs:${shopId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'print_jobs', filter: `shop_id=eq.${shopId}` }, schedule)
      .subscribe(status => {
        if (status === 'SUBSCRIBED') schedule()
      })
    const timer = setInterval(() => void refresh(), 60_000)
    window.addEventListener('focus', schedule)
    window.addEventListener('online', schedule)
    return () => {
      clearTimeout(debounce)
      clearInterval(timer)
      window.removeEventListener('focus', schedule)
      window.removeEventListener('online', schedule)
      void supabase.removeChannel(channel)
    }
  }, [shopId, refresh])

  const deps: FlowDeps = useMemo(
    () => ({
      journal,
      claim: async id => {
        const { data, error } = await supabase.from('print_jobs').update({ status: 'printing' }).eq('id', id).eq('status', 'pending').select('id')
        if (error) throw new Error(error.message)
        return (data?.length ?? 0) > 0
      },
      setStatus: async (id, from, to) => {
        const { data, error } = await supabase.from('print_jobs').update({ status: to }).eq('id', id).eq('status', from).select('id')
        if (error) throw new Error(error.message)
        return (data?.length ?? 0) > 0
      },
      download: async job => {
        const { data, error } = await supabase.storage.from('jobs').download((job as Job).storage_path)
        if (error || !data) throw new Error('the file is no longer available')
        return new Uint8Array(await data.arrayBuffer())
      },
      print: (pdf, req) => printPdf(pdf, req),
    }),
    [journal],
  )

  const setMsg = (id: string, m: JobMessage | null) =>
    setMessages(prev => {
      const next = { ...prev }
      if (m) next[id] = m
      else delete next[id]
      return next
    })
  const setJobBusy = (id: string, on: boolean) =>
    setBusy(prev => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const run = useCallback(
    async (job: Job, mode: 'new' | 'retryClaimed' | 'reprint', o: PrintOverrides = {}) => {
      if (inFlight.current.has(job.id)) return
      inFlight.current.add(job.id)
      setJobBusy(job.id, true)
      setMsg(job.id, { tone: 'info', text: 'Checking the printer and sending…' })
      const options: PrintRequestOptions = {
        printer: o.printer ?? printerFor(settingsRef.current, o.color ?? job.color),
        copies: o.copies ?? job.copies,
        color: o.color ?? job.color,
        duplex: o.duplex ?? job.duplex,
        paper: o.paper ?? job.paper,
        orientation: o.orientation ?? job.orientation,
        force: o.force,
        pages: (o.pages === undefined ? job.page_ranges : o.pages) ?? undefined,
      }
      try {
        const result = await runPrint(deps, job, options, mode)
        const m = describe(result)
        setMsg(job.id, m)
        setLastResult({ jobId: job.id, text: `${job.customer_name}: ${m.text}` })
      } finally {
        inFlight.current.delete(job.id)
        setJobBusy(job.id, false)
        setJournalVersion(v => v + 1)
        void refresh()
      }
    },
    [deps, refresh],
  )

  const print = useCallback((job: Job, o?: PrintOverrides) => run(job, 'new', o), [run])
  const retryUncertain = useCallback(
    (job: Job, o?: PrintOverrides) => run(job, job.status === 'printing' ? 'retryClaimed' : 'new', o),
    [run],
  )
  const reprint = useCallback((job: Job, o?: PrintOverrides) => run(job, 'reprint', o), [run])

  const confirmPrinted = useCallback(
    async (job: Job) => {
      if (job.status === 'printing') {
        const ok = await deps.setStatus(job.id, 'printing', 'printed').catch(() => false)
        if (!ok) {
          setMsg(job.id, { tone: 'error', text: 'Could not update the job. Check the connection and try again.' })
          return
        }
      }
      journal.confirm(job.id)
      setMsg(job.id, { tone: 'ok', text: 'Confirmed printed. The file has been deleted.' })
      await removeFile(job)
      setJournalVersion(v => v + 1)
      void refresh()
    },
    [deps, journal, refresh],
  )

  const reject = useCallback(
    async (job: Job, reason: string) => {
      setJobBusy(job.id, true)
      const { error } = await supabase
        .from('print_jobs')
        .update({ status: 'rejected', reject_reason: reason.slice(0, 200) || null })
        .eq('id', job.id)
      if (error) setMsg(job.id, { tone: 'error', text: error.message })
      else await removeFile(job)
      setJobBusy(job.id, false)
      void refresh()
    },
    [refresh],
  )

  const requeue = useCallback(
    async (job: Job) => {
      const ok = await deps.setStatus(job.id, 'printing', 'pending').catch(() => false)
      setMsg(job.id, ok ? { tone: 'info', text: 'Back in the queue. It will not print automatically on this PC.' } : { tone: 'error', text: 'Could not move the job back.' })
      void refresh()
    },
    [deps, refresh],
  )

  const setPayment = useCallback(
    async (job: Job, p: PaymentUpdate) => {
      const patch =
        p.status === 'paid'
          ? { payment_status: 'paid', payment_method: p.method ?? 'cash', payment_amount_paise: p.amountPaise ?? job.estimated_paise }
          : { payment_status: 'unpaid', payment_method: null, payment_amount_paise: null }
      const { error } = await supabase.from('print_jobs').update(patch).eq('id', job.id)
      if (error) setMsg(job.id, { tone: 'error', text: `Could not save the payment: ${error.message}` })
      else setMsg(job.id, p.status === 'paid' ? { tone: 'ok', text: 'Payment recorded.' } : { tone: 'info', text: 'Marked as not paid.' })
      void refresh()
    },
    [refresh],
  )

  // Views for the UI (recomputed when jobs, busy state or the journal change).
  const views = useMemo(() => {
    const v: Record<string, JobView> = {}
    for (const j of jobs) v[j.id] = viewOf(j, journal.get(j.id), busy.has(j.id))
    return v
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, busy, journalVersion, journal])

  // Sync "printed" for jobs that reached the printer while the network was down.
  useEffect(() => {
    for (const j of jobs) {
      if (needsStatusSync(j, journal.get(j.id), inFlight.current.has(j.id))) {
        void deps
          .setStatus(j.id, 'printing', 'printed')
          .then(ok => {
            if (ok) void refresh()
          })
          .catch(() => {})
      }
    }
  }, [jobs, journal, deps, refresh])

  // Auto-print: only jobs never attempted on this PC (no automatic duplicates).
  useEffect(() => {
    if (!settings.autoPrint) return
    for (const j of jobs) {
      if (canAutoPrint(j, journal.get(j.id), inFlight.current.has(j.id))) void run(j, 'new')
    }
  }, [jobs, settings.autoPrint, journal, run])

  return { jobs, views, loading, error, busy, messages, lastResult, print, retryUncertain, reprint, confirmPrinted, reject, requeue, setPayment, refresh }
}
