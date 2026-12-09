import { useEffect, useState } from 'react'
import { configError } from './lib/api'
import { useI18n } from './lib/i18n'
import { navigate } from './lib/router'
import Home from './pages/Home'
import ShopUpload from './pages/ShopUpload'
import JobStatusPage from './pages/JobStatus'

type Route = { page: 'home' } | { page: 'shop'; shopId: string } | { page: 'job'; jobId: string; token: string }

function parseRoute(): Route {
  const path = window.location.pathname
  const shop = path.match(/^\/s\/([a-z0-9-]{3,40})\/?$/)
  if (shop) return { page: 'shop', shopId: shop[1] }
  const job = path.match(/^\/j\/([0-9a-f-]{36})\/?$/i)
  if (job) return { page: 'job', jobId: job[1], token: decodeURIComponent(window.location.hash.slice(1)) }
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
    <div className="shell">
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
        {configError ? (
          <div className="notice error">{configError}</div>
        ) : route.page === 'shop' ? (
          <ShopUpload key={route.shopId} shopId={route.shopId} t={i18n.t} />
        ) : route.page === 'job' ? (
          <JobStatusPage key={route.jobId} jobId={route.jobId} token={route.token} t={i18n.t} />
        ) : (
          <Home t={i18n.t} />
        )}
      </main>
    </div>
  )
}
