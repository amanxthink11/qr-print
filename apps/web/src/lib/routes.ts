// Portal and website routes.
// /s/:shopId and /j/:jobId#token are printed on QR posters and shared with
// customers: their shape must never change (PHASE-0-AUDIT R-1/R-2).
// Pure function so tests can pin the behaviour.

export type LegalPage = 'terms' | 'privacy' | 'refunds' | 'contact'
export type MarketingPage = 'features' | 'how-it-works' | 'pricing' | 'download' | 'security' | 'docs'
export type UseCaseSlug = 'xerox-shops' | 'csc-centres' | 'cyber-cafes' | 'stationery-shops'

export type Route =
  | { page: 'home' }
  | { page: 'marketing'; name: MarketingPage }
  | { page: 'use-case'; slug: UseCaseSlug }
  | { page: 'legal'; doc: LegalPage }
  | { page: 'shop'; shopId: string }
  | { page: 'job'; jobId: string; token: string }
  | { page: 'not-found' }

export const LEGAL_PAGES: LegalPage[] = ['terms', 'privacy', 'refunds', 'contact']
export const MARKETING_PAGES: MarketingPage[] = ['features', 'how-it-works', 'pricing', 'download', 'security', 'docs']
export const USE_CASES: UseCaseSlug[] = ['xerox-shops', 'csc-centres', 'cyber-cafes', 'stationery-shops']

/** Every indexable website path (used for the sitemap test and footer). */
export const SITE_PATHS: string[] = [
  '/',
  ...MARKETING_PAGES.map(p => `/${p}`),
  ...USE_CASES.map(s => `/use-cases/${s}`),
  ...LEGAL_PAGES.map(p => `/${p}`),
]

export function parseRoute(pathname: string, hash: string): Route {
  // Customer routes first, unchanged from QR Print.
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

  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/') return { page: 'home' }

  const useCase = path.match(/^\/use-cases\/([a-z-]+)$/)
  if (useCase && (USE_CASES as string[]).includes(useCase[1])) return { page: 'use-case', slug: useCase[1] as UseCaseSlug }

  const single = path.match(/^\/([a-z-]+)$/)
  if (single) {
    if ((LEGAL_PAGES as string[]).includes(single[1])) return { page: 'legal', doc: single[1] as LegalPage }
    if ((MARKETING_PAGES as string[]).includes(single[1])) return { page: 'marketing', name: single[1] as MarketingPage }
  }
  return { page: 'not-found' }
}

/** Customer-facing portal routes get a minimal header without marketing navigation. */
export const isPortalRoute = (r: Route) => r.page === 'shop' || r.page === 'job'
