// HTTP + crypto helpers for Edge Functions (Deno).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { createLogger, type Logger } from './log.ts'

// PORTAL_ORIGIN: comma-separated origins allowed to call the functions from a
// browser (e.g. https://print.example.com). The desktop app's own origins are
// always allowed. Unset = any origin (local development).
const portalOrigins = (Deno.env.get('PORTAL_ORIGIN') ?? '')
  .split(',')
  .map(s => s.trim().replace(/\/+$/, ''))
  .filter(Boolean)
const DESKTOP_ORIGINS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost', 'http://localhost:1420']

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  let allow = '*'
  if (portalOrigins.length > 0) {
    allow = [...portalOrigins, ...DESKTOP_ORIGINS].includes(origin) ? origin : portalOrigins[0]
  }
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function errorResponse(status: number, error: string): Response {
  return json(status, { error })
}

/**
 * Deno.serve wrapper for browser-facing functions: answers CORS preflight,
 * rejects non-POST, adds CORS headers for the caller's origin, and turns
 * unexpected exceptions into a generic 500 (no stack traces to clients).
 */
export function serve(fn: string, handler: (req: Request, log: Logger) => Promise<Response>) {
  Deno.serve(async req => {
    const cors = corsHeaders(req)
    const log = requestLogger(fn, req)
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    let res: Response
    if (req.method !== 'POST') {
      res = errorResponse(405, 'Method not allowed')
    } else {
      try {
        res = await handler(req, log)
      } catch (e) {
        await log.alert('unhandled', 'Unhandled error', { error: e })
        res = errorResponse(500, 'Internal error')
      }
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
    res.headers.set('x-request-id', log.requestId)
    log.info('request.done', { status: res.status })
    return res
  })
}

export async function readJson(req: Request, maxBytes = 16 * 1024): Promise<Record<string, unknown> | null> {
  const text = await req.text()
  if (text.length > maxBytes) return null
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function adminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** The signed-in user behind a request's Authorization header, or null. */
export async function requestUser(req: Request, admin: SupabaseClient) {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return null
  const { data, error } = await admin.auth.getUser(token)
  return error || !data.user ? null : data.user
}

export { hmacSha256Hex, ipHash, randomToken, sha256Hex, timingSafeEqual } from './crypto.ts'

/**
 * Caller IP as reported by the Supabase gateway (first X-Forwarded-For hop).
 * Only used as a rate-limit key: it can be shared (mobile carrier NAT) or,
 * behind some proxies, influenced by the client, so per-shop limits back it up.
 */
export function clientIp(req: Request): string {
  const raw =
    req.headers.get('x-forwarded-for')?.split(',')[0] ??
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-real-ip') ??
    ''
  const ip = raw.trim()
  return /^[0-9A-Fa-f:.]{2,45}$/.test(ip) ? ip : 'unknown'
}

/** Structured logger for one request (see log.ts for what is never logged). */
export function requestLogger(fn: string, req?: Request): Logger {
  const incoming = req?.headers.get('sb-request-id') ?? req?.headers.get('x-request-id') ?? ''
  return createLogger({
    fn,
    requestId: /^[A-Za-z0-9-]{8,80}$/.test(incoming) ? incoming : undefined,
    env: name => Deno.env.get(name),
  })
}

/** Rate-limit key for the caller's IP (keyed hash; see crypto.ipHash). */
export function ipHashKey(): string {
  return Deno.env.get('IP_HASH_SALT') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
}