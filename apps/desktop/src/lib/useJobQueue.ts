import { useCallback, useEffect, useRef, useState } from 'react'
import { printPdf } from './printing'
import { printerFor, type LocalSettings } from './settings'
import { supabase, type Job } from './supabase'

const VISIBLE_HOURS = 12

export interface QueueApi {
  jobs: Job[]
  loading: boolean
  error: string | null
  busy: ReadonlySet<string>
  jobErrors: Readonly<Record<string, string>>
  print: (job: Job) => Promise<void>
  reject: (job: Job, reason: string) => Promise<void>
  requeue: (job: Job) => Promise<void>
  refresh: () => Promise<void>
}

async function removeFile(job: Job) {
  // Best effort: the cleanup function deletes anything left behind.
  await supabase.storage.from('jobs').remove([job.storage_path]).catch(() => {})
}

/**
 * The shop's live queue: initial load + Realtime + a slow safety refresh.
 * All side effects (printing) happen in effects/handlers, never inside
 * state updaters, so a job can't be printed twice by a re-render.
 */
export function useJobQueue(shopId: string, settings: LocalSettings, onNewJob: () => void): QueueApi {
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [jobErrors, setJobErrors] = useState<Record<string, string>>({})

  const inFlight = useRef(new Set<string>())
  const autoTried = useRef(new Set<string>())
  const knownIds = useRef<Set<string> | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const onNewJobRef = useRef(onNewJob)
  onNewJobRef.current = onNewJob

  const refresh = useCallback(async () => {
    const since = new Date(Date.now() - VISIBLE_HOURS * 3600_000).toISOString()
    const { data, error } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('shop_id', shopId)
      .in('status', ['pending', 'printing', 'printed', 'rejected'])
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(200)
    setLoading(false)
    if (error) {
      setError(error.message)
      return
    }
    setError(null)
    const rows = (data ?? []) as Job[]
    if (knownIds.current) {
      const fresh = rows.some(j => j.status === 'pending' && !knownIds.current!.has(j.id))
      if (fresh) onNewJobRef.current()
    }
    knownIds.current = new Set(rows.map(j => j.id))
    setJobs(rows)
  }, [shopId])

  // Realtime pushes + periodic and on-focus refresh as a safety net.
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
    return () => {
      clearTimeout(debounce)
      clearInterval(timer)
      window.removeEventListener('focus', schedule)
      void supabase.removeChannel(channel)
    }
  }, [shopId, refresh])

  const setJobBusy = (id: string, on: boolean) =>
    setBusy(prev => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const setJobError = (id: string, msg: string | null) =>
    setJobErrors(prev => {
      const next = { ...prev }
      if (msg) next[id] = msg
      else delete next[id]
      return next
    })

  const print = useCallback(
    async (job: Job) => {
      if (inFlight.current.has(job.id)) return
      inFlight.current.add(job.id)
      setJobBusy(job.id, true)
      setJobError(job.id, null)
      try {
        // Claim: only succeeds if the job is still pending, so two PCs of the
        // same shop can never print the same job.
        const { data: claimed, error: claimErr } = await supabase
          .from('print_jobs')
          .update({ status: 'printing' })
          .eq('id', job.id)
          .eq('status', 'pending')
          .select('id')
        if (claimErr) throw new Error(claimErr.message)
        if (!claimed || claimed.length === 0) return

        try {
          const { data: blob, error: dlErr } = await supabase.storage.from('jobs').download(job.storage_path)
          if (dlErr || !blob) throw new Error('Could not download the document (it may have expired)')
          const bytes = new Uint8Array(await blob.arrayBuffer())
          await printPdf(bytes, {
            printer: printerFor(settingsRef.current, job.color),
            copies: job.copies,
            color: job.color,
            duplex: job.duplex,
            paper: job.paper,
            orientation: job.orientation,
            jobName: `${job.customer_name} - ${job.file_name}`,
          })
        } catch (e) {
          // Put it back in the queue so it can be retried.
          await supabase.from('print_jobs').update({ status: 'pending' }).eq('id', job.id).eq('status', 'printing')
          throw e
        }

        await supabase.from('print_jobs').update({ status: 'printed' }).eq('id', job.id)
        await removeFile(job)
      } catch (e) {
        setJobError(job.id, e instanceof Error ? e.message : String(e))
      } finally {
        inFlight.current.delete(job.id)
        setJobBusy(job.id, false)
        void refresh()
      }
    },
    [refresh],
  )

  const reject = useCallback(
    async (job: Job, reason: string) => {
      setJobBusy(job.id, true)
      const { error } = await supabase
        .from('print_jobs')
        .update({ status: 'rejected', reject_reason: reason.slice(0, 200) || null })
        .eq('id', job.id)
      if (error) setJobError(job.id, error.message)
      else await removeFile(job)
      setJobBusy(job.id, false)
      void refresh()
    },
    [refresh],
  )

  const requeue = useCallback(
    async (job: Job) => {
      const { error } = await supabase.from('print_jobs').update({ status: 'pending' }).eq('id', job.id).eq('status', 'printing')
      if (error) setJobError(job.id, error.message)
      void refresh()
    },
    [refresh],
  )

  // Auto-print: each pending job is tried automatically at most once; a failed
  // job then waits for the shopkeeper.
  useEffect(() => {
    if (!settings.autoPrint) return
    for (const job of jobs) {
      if (job.status === 'pending' && !autoTried.current.has(job.id) && !inFlight.current.has(job.id)) {
        autoTried.current.add(job.id)
        void print(job)
      }
    }
  }, [jobs, settings.autoPrint, print])

  return { jobs, loading, error, busy, jobErrors, print, reject, requeue, refresh }
}
