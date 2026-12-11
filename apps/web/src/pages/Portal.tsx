// Customer portal entry (lazy-loaded): the upload page /s/:shopId and the job
// status page /j/:jobId#token. Kept in its own chunk so website visitors never
// download the Supabase client or pdf-lib. Behaviour of both pages is unchanged.
import { configError } from '../lib/api'
import type { T } from '../lib/i18n'
import type { Route } from '../lib/routes'
import JobStatusPage from './JobStatus'
import ShopUpload from './ShopUpload'

type PortalRoute = Extract<Route, { page: 'shop' } | { page: 'job' }>

export default function Portal({ route, t }: { route: PortalRoute; t: T }) {
  if (configError) return <div className="notice error">{configError}</div>
  return route.page === 'shop' ? (
    <ShopUpload key={route.shopId} shopId={route.shopId} t={t} />
  ) : (
    <JobStatusPage key={route.jobId} jobId={route.jobId} token={route.token} t={t} />
  )
}
