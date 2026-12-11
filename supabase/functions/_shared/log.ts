// Structured JSON logging + alert hook for Edge Functions (pure TypeScript;
// the runtime-specific bits are injected so tests can run it in Node).
//
// Rules:
//  * Never log document contents, tokens, secrets, signatures, request
//    bodies, names, e-mails, phone numbers, UPI ids or IP addresses. Fields
//    with such keys are replaced by "[redacted]" whatever their value.
//  * Strings are cut to 300 characters; objects deeper than 3 levels dropped.
//  * alert() also POSTs a short text to ALERT_WEBHOOK_URL (Slack, Discord,
//    Google Chat, Better Stack ... any "incoming webhook"), at most once per
//    alert key per 10 minutes per function instance.

export type Level = 'debug' | 'info' | 'warn' | 'error'

const SENSITIVE_KEY =
  /token|secret|password|passwd|authorization|cookie|signature|apikey|api_key|service_role|payload|body|content|bytes|file_data|email|phone|contact|vpa|upi|customer_name|^name$|full_name|address|^ip$|client_ip|x-forwarded-for/i

const MAX_STRING = 300

export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (value instanceof Error) return { name: value.name, message: redact(value.message, depth + 1) }
  if (depth >= 3) return '[truncated]'
  if (Array.isArray(value)) return value.slice(0, 20).map(v => redact(v, depth + 1))
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return '[redacted]'
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1)
    }
    return out
  }
  return String(value)
}

export interface LoggerDeps {
  fn: string
  requestId?: string
  env: (name: string) => string | undefined
  write?: (line: string) => void
  fetch?: typeof fetch
  now?: () => number
}

const lastAlert = new Map<string, number>()

export function createLogger(deps: LoggerDeps) {
  const write = deps.write ?? ((line: string) => console.log(line))
  const now = deps.now ?? Date.now
  const requestId = deps.requestId ?? crypto.randomUUID()

  const log = (level: Level, event: string, fields: Record<string, unknown> = {}) => {
    write(
      JSON.stringify({
        ts: new Date(now()).toISOString(),
        level,
        fn: deps.fn,
        request_id: requestId,
        event,
        ...(redact(fields) as Record<string, unknown>),
      }),
    )
  }

  /** Logs at error level and notifies the alert webhook (throttled). Never throws. */
  const alert = async (key: string, message: string, fields: Record<string, unknown> = {}) => {
    log('error', `alert.${key}`, { message, ...fields })
    const url = deps.env('ALERT_WEBHOOK_URL')
    if (!url || !/^https:\/\//.test(url)) return
    const k = `${deps.fn}:${key}`
    const t = now()
    if ((lastAlert.get(k) ?? 0) > t - 10 * 60 * 1000) return
    lastAlert.set(k, t)
    const text = `[PrintMonk ${deps.env('APP_ENV') ?? 'production'}] ${deps.fn}: ${message}`.slice(0, 500)
    try {
      await (deps.fetch ?? fetch)(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // "text" (Slack, Google Chat, Mattermost) + "content" (Discord).
        body: JSON.stringify({ text, content: text }),
        signal: AbortSignal.timeout(3000),
      })
    } catch {
      log('warn', 'alert.delivery_failed', { key })
    }
  }

  return {
    requestId,
    debug: (e: string, f?: Record<string, unknown>) => log('debug', e, f),
    info: (e: string, f?: Record<string, unknown>) => log('info', e, f),
    warn: (e: string, f?: Record<string, unknown>) => log('warn', e, f),
    error: (e: string, f?: Record<string, unknown>) => log('error', e, f),
    alert,
  }
}

export type Logger = ReturnType<typeof createLogger>

/** For tests. */
export function resetAlertThrottle() {
  lastAlert.clear()
}
