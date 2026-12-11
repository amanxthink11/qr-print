import { useEffect, useState } from 'react'
import { brand } from '@brand'
import { configError } from './lib/api'
import { useI18n } from './lib/i18n'
import { navigate } from './lib/router'
import { parseRoute, type Route } from './lib/routes'
import Footer from './components/Footer'
import Logo from './components/Logo'
import Landing from './pages/Landing'
import Legal from './pages/Legal'
import ShopUpload from './pages/ShopUpload'
import JobStatusPage from './pages/JobStatus'

const currentRoute = (): Route => parseRoute(window.location.pathname, window.location.hash)

export default function App() {
  const [route, setRoute] = useState<Route>(currentRoute)
  const i18n = useI18n()

  useEffect(() => {
    const onPop = () => setRoute(currentRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  return (
    <div className={`shell ${route.page === 'home' || route.page === 'legal' ? 'wide' : ''}`}>
      <header className="topbar">
        <a
          className="brand"
          href="/"
          aria-label={`${brand.name} home`}
          onClick={e => {
            e.preventDefault()
            navigate('/')
          }}
        >
          <Logo size={26} />
          <span>{brand.name}</span>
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
