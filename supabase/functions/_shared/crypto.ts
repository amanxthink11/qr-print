// Web Crypto helpers. Uses only globalThis.crypto, so the same file runs in
// Deno (Edge Functions) and Node (tests).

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

/** Constant-time comparison (length is not secret). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  let diff = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diff === 0
}

/** 32 random bytes, base64url: the customer's secret job token. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Keyed hash of a client IP for rate limiting. Without a key an IPv4 hash
 * can be reversed by trying all 2^32 addresses, so a key is mandatory: the
 * IP_HASH_SALT secret, or (if unset) the service-role key, which never
 * leaves the server.
 */
export async function ipHash(ip: string, key: string): Promise<string> {
  if (!key) throw new Error('ipHash needs a secret key')
  return hmacSha256Hex(key, `ip:${ip}`)
}
