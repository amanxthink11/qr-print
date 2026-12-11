import { lazy, Suspense, useEffect, useState } from 'react'
import SiteFooter from './components/SiteFooter'
import SiteHeader from './components/SiteHeader'
import { Container } from './components/ui'
import { useI18n } from './lib/i18n'
import { usePageMeta } from './lib/meta'
import { isPortalRoute, parseRoute, type Route } from './lib/routes'
import { content } from './marketing/content'
import { Docs, Download, Features, Home, HowItWorks, NotFound, Pricing, Security, UseCase } from './marketing/pages'
import Legal from './pages/Legal'
import { site } from './site'

// The customer portal (Supabase client, pdf-lib) loads only on /s and /j.
const Portal = lazy(() => import('./pages/Portal'))

const currentRoute = (): Route => parseRoute(window.location.pathname, window.location.hash)

const MARKETING = {
  features: Features,
  'how-it-works': HowItWorks,
  pricing: Pricing,
  download: Download,
  security: Security,
  docs: Docs,
} as const

function LegalPage({ doc, lang }: { doc: Extract<Route, { page: 'legal' }>['doc']; lang: 'en' | 'hi' }) {
  const titles = { terms: 'Terms of Service', privacy: 'Privacy Policy', refunds: 'Cancellation and Refund Policy', contact: 'Contact us' }
  usePageMeta({
    title: `${titles[doc]} · ${site.product}`,
    description: `${titles[doc]} for ${site.product}.`,
    path: `/${doc}`,
    lang,
  })
  return (
    <section className="section">
      <Container narrow>
        <Legal key={doc} page={doc} />
      </Container>
    </section>
  )
}

function PortalMeta({ lang }: { lang: 'en' | 'hi' }) {
  // Customer pages carry private links: keep them out of search engines.
  usePageMeta({ title: `${site.product}: ${content[lang].hero.eyebrow}`, description: content[lang].meta.home.description, path: '/', lang, noindex: true })
  return null
}

export default function App() {
  const [route, setRoute] = useState<Route>(currentRoute)
  const i18n = useI18n()
  const c = content[i18n.lang]
  const portal = isPortalRoute(route)

  useEffect(() => {
    const onPop = () => {
      setRoute(currentRoute())
      if (!window.location.hash) window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  return (
    <div className={`app${portal ? ' app-portal' : ''}`}>
      <SiteHeader
        c={c}
        languageLabel={i18n.t('language')}
        onToggleLanguage={i18n.toggle}
        currentPath={window.location.pathname}
        minimal={portal}
      />
      <main id="main" tabIndex={-1}>
        {route.page === 'shop' || route.page === 'job' ? (
          <div className="shell">
            <PortalMeta lang={i18n.lang} />
            <Suspense fallback={<p className="muted">…</p>}>
              <Portal route={route} t={i18n.t} />
            </Suspense>
          </div>
        ) : route.page === 'legal' ? (
          <LegalPage doc={route.doc} lang={i18n.lang} />
        ) : route.page === 'marketing' ? (
          (() => {
            const Page = MARKETING[route.name]
            return <Page key={route.name} lang={i18n.lang} />
          })()
        ) : route.page === 'use-case' ? (
          <UseCase key={route.slug} slug={route.slug} lang={i18n.lang} />
        ) : route.page === 'home' ? (
          <Home lang={i18n.lang} />
        ) : (
          <NotFound lang={i18n.lang} />
        )}
      </main>
      <SiteFooter c={c} minimal={portal} />
    </div>
  )
}
