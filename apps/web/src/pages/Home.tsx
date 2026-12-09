import { navigate } from '../lib/router'
import type { T } from '../lib/i18n'
import { jobLink, recentJobs } from '../lib/storage'

export default function Home({ t }: { t: T }) {
  const jobs = recentJobs()
  return (
    <section className="stack">
      <h1>{t('tagline')}</h1>
      <p className="muted">{t('homeScan')}</p>

      {jobs.length > 0 && (
        <div className="card">
          <h2>{t('recent')}</h2>
          <ul className="plain-list">
            {jobs.map(j => (
              <li key={j.jobId}>
                <a
                  href={jobLink(j.jobId, j.token)}
                  onClick={e => {
                    e.preventDefault()
                    navigate(jobLink(j.jobId, j.token))
                  }}
                >
                  {j.fileName}
                </a>
                <span className="muted small"> · {j.shopName}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
