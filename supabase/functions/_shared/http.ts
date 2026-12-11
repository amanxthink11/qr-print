// HTTP + crypto helpers for Edge Functions (Deno).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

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
export function serve(handler: (req: Request) => Promise<Response>) {
  Deno.serve(async req => {
    const cors = corsHeaders(req)
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    let res: Response
    if (req.method !== 'POST') {
      res = errorResponse(405, 'Method not allowed')
    } else {
      try {
        res = await handler(req)
      } catch (e) {
        console.error(e)
        res = errorResponse(500, 'Internal error')
      }
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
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

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')

export async function sha256Hex(input: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)))
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)))
}

/** 32 random bytes, base64url: the customer's secret job token. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ?? 'unknown'
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  let diff = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diff === 0
}
