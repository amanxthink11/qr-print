// Portal routes. /s/:shopId and /j/:jobId#token are printed on QR posters and
// shared with customers: their shape must never change (PHASE-0-AUDIT R-1/R-2).
// Pure function so tests/routes.test.ts can pin the behaviour.

export type LegalPage = 'terms' | 'privacy' | 'refunds' | 'contact'

export type Route =
  | { page: 'home' }
  | { page: 'legal'; doc: LegalPage }
  | { page: 'shop'; shopId: string }
  | { page: 'job'; jobId: string; token: string }

export const LEGAL_PAGES: LegalPage[] = ['terms', 'privacy', 'refunds', 'contact']

export function parseRoute(pathname: string, hash: string): Route {
  const shop = pathname.match(/^\/s\/([a-z0-9-]{3,40})\/?$/)
  if (shop) return { page: 'shop', shopId: shop[1] }
  const job = pathname.match(/^\/j\/([0-9a-f-]{36})\/?$/i)
  if (job) {
    let token = hash.startsWith('#') ? hash.slice(1) : hash
    try {
      token = decodeURIComponent(token)
    } catch {
      // keep the raw value; a malformed token simply won't match any job
    }
    return { page: 'job', jobId: job[1], token }
  }
  const legal = pathname.match(/^\/([a-z]+)\/?$/)
  if (legal && (LEGAL_PAGES as string[]).includes(legal[1])) return { page: 'legal', doc: legal[1] as LegalPage }
  return { page: 'home' }
}
