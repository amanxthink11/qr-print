// Website regression tests: routing, server-rendered pages in both languages,
// internal links, honesty rules for marketing copy, and the sitemap.
import { readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { isPortalRoute, parseRoute, SITE_PATHS, USE_CASES } from '../apps/web/src/lib/routes.ts'
import { content } from '../apps/web/src/marketing/content.ts'
import {
  Docs,
  Download,
  Features,
  Home,
  HowItWorks,
  NotFound,
  Pricing,
  Security,
  UseCase,
} from '../apps/web/src/marketing/pages.tsx'
import SiteFooter from '../apps/web/src/components/SiteFooter.tsx'
import SiteHeader from '../apps/web/src/components/SiteHeader.tsx'
import Legal from '../apps/web/src/pages/Legal.tsx'

type Lang = 'en' | 'hi'
const LANGS: Lang[] = ['en', 'hi']

function renderPage(path: string, lang: Lang): string {
  const route = parseRoute(path, '')
  const pages: Record<string, ComponentType<{ lang: Lang }>> = {
    features: Features,
    'how-it-works': HowItWorks,
    pricing: Pricing,
    download: Download,
    security: Security,
    docs: Docs,
  }
  let body: string
  if (route.page === 'home') body = renderToString(createElement(Home, { lang }))
  else if (route.page === 'marketing') body = renderToString(createElement(pages[route.name], { lang }))
  else if (route.page === 'use-case') body = renderToString(createElement(UseCase, { lang, slug: route.slug }))
  else if (route.page === 'legal') body = renderToString(createElement(Legal, { page: route.doc }))
  else body = renderToString(createElement(NotFound, { lang }))
  const c = content[lang]
  const header = renderToString(
    createElement(SiteHeader, { c, languageLabel: 'हिंदी', onToggleLanguage: () => {}, currentPath: path }),
  )
  const footer = renderToString(createElement(SiteFooter, { c }))
  return header + body + footer
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&'))

describe('routes', () => {
  it('maps every website path', () => {
    expect(parseRoute('/', '')).toEqual({ page: 'home' })
    for (const p of ['features', 'how-it-works', 'pricing', 'download', 'security', 'docs']) {
      expect(parseRoute(`/${p}`, '')).toEqual({ page: 'marketing', name: p })
      expect(parseRoute(`/${p}/`, '')).toEqual({ page: 'marketing', name: p })
    }
    for (const s of USE_CASES) expect(parseRoute(`/use-cases/${s}`, '')).toEqual({ page: 'use-case', slug: s })
    for (const d of ['terms', 'privacy', 'refunds', 'contact']) expect(parseRoute(`/${d}`, '')).toEqual({ page: 'legal', doc: d })
  })

  it('keeps customer routes first and unchanged', () => {
    expect(parseRoute('/s/aman-singh', '')).toEqual({ page: 'shop', shopId: 'aman-singh' })
    // A shop could be called "pricing": /s/pricing is still that shop, not the pricing page.
    expect(parseRoute('/s/pricing', '')).toEqual({ page: 'shop', shopId: 'pricing' })
    const id = '16871844-b569-4cc5-8979-2e8c7ea5453e'
    expect(parseRoute(`/j/${id}`, '#tok_123')).toEqual({ page: 'job', jobId: id, token: 'tok_123' })
    expect(isPortalRoute(parseRoute('/s/aman-singh', ''))).toBe(true)
    expect(isPortalRoute(parseRoute('/pricing', ''))).toBe(false)
  })

  it('shows not-found for unknown paths', () => {
    for (const p of ['/nope', '/use-cases/banks', '/features/extra', '/S/aman-singh']) {
      expect(parseRoute(p, '')).toEqual({ page: 'not-found' })
    }
  })
})

describe('pages render in English and Hindi', () => {
  for (const lang of LANGS) {
    for (const path of SITE_PATHS) {
      it(`${lang} ${path}`, () => {
        const html = renderPage(path, lang)
        // exactly one page heading
        expect(html.match(/<h1[\s>]/g)?.length).toBe(1)
        // legal pages always reachable from the footer
        for (const legal of ['/terms', '/privacy', '/refunds', '/contact']) expect(html).toContain(`href="${legal}"`)
        // headings never skip a level in the page body (accessibility: heading-order)
        const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(m => Number(m[1]))
        for (let i = 1; i < levels.length; i++) {
          expect(levels[i] - levels[i - 1], `heading h${levels[i - 1]} -> h${levels[i]}`).toBeLessThanOrEqual(1)
        }
        // every image has alt text
        for (const img of html.match(/<img [^>]*>/g) ?? []) expect(img).toMatch(/alt="[^"]+"/)
        // every internal link resolves to a real page
        for (const href of hrefs(html)) {
          // skip external links and static files (React 19 adds <link rel=preload> for priority images)
          if (/^(https?:|mailto:|#)/.test(href) || /\.[a-z0-9]+$/i.test(href)) continue
          const [path, hash = ''] = href.split('#')
          expect(parseRoute(path, hash).page, `${href} on ${path}`).not.toBe('not-found')
        }
      })
    }
  }

  it('renders the not-found page', () => {
    expect(renderPage('/missing', 'en')).toContain(content.en.pages.notFound.title)
  })
})

describe('marketing honesty', () => {
  const all = LANGS.flatMap(lang => SITE_PATHS.map(p => renderPage(p, lang))).join('\n').toLowerCase()

  it('has no testimonials or invented usage statistics', () => {
    for (const phrase of ['testimonial', 'trusted by', 'happy customers', 'shops use', '5 star', '★', 'rated ']) {
      expect(all).not.toContain(phrase)
    }
    // No "N,000+ shops" style claims
    expect(all).not.toMatch(/\d[\d,]*\+\s*(shops|users|customers|prints)/)
  })

  it('does not advertise roadmap features as available', () => {
    for (const phrase of ['auto-update', 'lan mode', 'works offline', 'macos app', 'linux app', 'id-card tool', 'id card tool']) {
      expect(all).not.toContain(phrase)
    }
    // end-to-end encryption is only mentioned as something PrintMonk does NOT do
    expect(content.en.pages.security.limits.toLowerCase()).toContain('not end-to-end encrypted')
    expect(all.match(/end-to-end/g) ?? []).toHaveLength(1) // only the English "limits" note
    expect(content.hi.pages.security.limits).toContain('एंड-टू-एंड एन्क्रिप्टेड नहीं')
  })

  it('shows the real plan limits in the compare table', () => {
    for (const lang of LANGS) {
      const [, free, pro] = content[lang].pricing.compareRows[0]
      expect(free).toBe('100')
      expect(pro).toMatch(/^10,000 /)
    }
  })

  it('says Pro payments are not yet online', () => {
    expect(renderPage('/pricing', 'en')).toContain(content.en.pricing.payNote)
    expect(renderPage('/pricing', 'hi')).toContain(content.hi.pricing.payNote)
  })

  it('uses the real screenshots that ship with the site', () => {
    const html = renderPage('/', 'en')
    for (const src of ['/screenshots/desk-dashboard.jpg', '/screenshots/portal-upload-en.jpg']) {
      expect(html).toContain(src)
      expect(() => readFileSync(new URL(`../apps/web/public${src}`, import.meta.url))).not.toThrow()
    }
  })
})

describe('translations', () => {
  it('Hindi content has the same shape as English', () => {
    const shape = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v
    expect(shape(content.hi)).toEqual(shape(content.en))
  })

  it('Hindi pages are actually in Hindi', () => {
    expect(renderPage('/', 'hi')).toContain(content.hi.hero.title)
    expect(/[ऀ-ॿ]/.test(content.hi.hero.title)).toBe(true)
  })
})

describe('SEO files', () => {
  const read = (p: string) => readFileSync(new URL(`../apps/web/public/${p}`, import.meta.url), 'utf8')

  it('sitemap lists exactly the website pages', () => {
    const locs = [...read('sitemap.xml').matchAll(/<loc>https:\/\/qr-print-omega\.vercel\.app([^<]*)<\/loc>/g)].map(m => m[1])
    expect(locs.sort()).toEqual([...SITE_PATHS].sort())
  })

  it('robots.txt keeps customer links out of search engines', () => {
    const robots = read('robots.txt')
    expect(robots).toContain('Disallow: /s/')
    expect(robots).toContain('Disallow: /j/')
  })
})
