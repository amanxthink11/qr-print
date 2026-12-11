import { useEffect, useState } from 'react'
import { configError } from './lib/api'
import { useI18n } from './lib/i18n'
import { navigate } from './lib/router'
import Footer from './components/Footer'
import Landing from './pages/Landing'
import Legal, { type LegalPage } from './pages/Legal'
import ShopUpload from './pages/ShopUpload'
import JobStatusPage from './pages/JobStatus'

type Route =
  | { page: 'home' }
  | { page: 'legal'; doc: LegalPage }
  | { page: 'shop'; shopId: string }
  | { page: 'job'; jobId: string; token: string }

const LEGAL_PAGES: LegalPage[] = ['terms', 'privacy', 'refunds', 'contact']

function parseRoute(): Route {
  const path = window.location.pathname
  const shop = path.match(/^\/s\/([a-z0-9-]{3,40})\/?$/)
  if (shop) return { page: 'shop', shopId: shop[1] }
  const job = path.match(/^\/j\/([0-9a-f-]{36})\/?$/i)
  if (job) return { page: 'job', jobId: job[1], token: decodeURIComponent(window.location.hash.slice(1)) }
  const legal = path.match(/^\/([a-z]+)\/?$/)
  if (legal && (LEGAL_PAGES as string[]).includes(legal[1])) return { page: 'legal', doc: legal[1] as LegalPage }
  return { page: 'home' }
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseRoute)
  const i18n = useI18n()

  useEffect(() => {
    const onPop = () => setRoute(parseRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  return (
    <div className={`shell ${route.page === 'home' || route.page === 'legal' ? 'wide' : ''}`}>
      <header className="topbar">
        <a
          className="brand"
          href="/"
          onClick={e => {
            e.preventDefault()
            navigate('/')
          }}
        >
          <span className="brand-mark" aria-hidden="true" />
          {i18n.t('appName')}
        </a>
        <button type="button" className="link-button" onClick={i18n.toggle}>
          {i18n.t('language')}
        </button>
      </header>

      <main className="content">
        {route.page === 'legal' ? (
          <Legal key={route.doc} page={route.doc} />
        ) : configError ? (
          <div className="notice error">{configError}</div>
        ) : route.page === 'shop' ? (
          <ShopUpload key={route.shopId} shopId={route.shopId} t={i18n.t} />
        ) : route.page === 'job' ? (
          <JobStatusPage key={route.jobId} jobId={route.jobId} token={route.token} t={i18n.t} />
        ) : (
          <Landing t={i18n.t} />
        )}
      </main>
      <Footer />
    </div>
  )
}
