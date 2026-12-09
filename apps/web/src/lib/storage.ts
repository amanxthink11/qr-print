// Small localStorage helpers. Only non-sensitive convenience data lives here:
// the customer's name and links to their own recent jobs.

const NAME_KEY = 'qrprint.name'
const JOBS_KEY = 'qrprint.recentJobs'

export interface RecentJob {
  jobId: string
  token: string
  fileName: string
  shopName: string
  createdAt: number
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode: ignore */
  }
}

export const savedName = () => safeGet(NAME_KEY) ?? ''
export const saveName = (name: string) => safeSet(NAME_KEY, name)

export function recentJobs(): RecentJob[] {
  try {
    const list = JSON.parse(safeGet(JOBS_KEY) ?? '[]') as RecentJob[]
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000
    return Array.isArray(list) ? list.filter(j => j.createdAt > dayAgo) : []
  } catch {
    return []
  }
}

export function rememberJob(job: RecentJob) {
  safeSet(JOBS_KEY, JSON.stringify([job, ...recentJobs().filter(j => j.jobId !== job.jobId)].slice(0, 10)))
}

/** Status links keep the secret token in the #fragment, which browsers never send to servers. */
export const jobLink = (jobId: string, token: string) => `/j/${jobId}#${token}`
