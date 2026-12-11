import { brand } from '@brand'
import { formatMoney, PLAN_LIMITS, PRO_PRICE_PAISE } from '@rules'
import { navigate } from '../lib/router'
import type { T } from '../lib/i18n'
import { jobLink, recentJobs } from '../lib/storage'
import { site } from '../site'

const features: [string, string][] = [
  ['Private by design', 'Files are stored privately and deleted automatically after printing or within 24 hours. Only your shop can open them.'],
  ['One-click silent printing', 'Jobs appear instantly on your counter PC. Press Print, or turn on auto-print. No dialogs, no PDF viewer.'],
  ['UPI straight to you', 'Customers get a "Pay with UPI" button with the amount filled in. The money goes to your account. We take 0% commission.'],
  ['No app for customers', 'Customers scan your QR code and upload from any phone browser. Photos become a PDF automatically, in Hindi or English.'],
  ['Copies, colour, duplex, paper', 'Customers choose print options themselves, so there is no back-and-forth at the counter, and you see the page count before printing.'],
  ['Open source', 'MIT licensed and self-hostable. Your shop is never locked in, and anyone can check how your customers\' files are handled.'],
]

const faqs: [string, string][] = [
  ['Do customers need to install an app?', 'No. They scan your QR code and upload from their phone\'s browser.'],
  ['Do you take a commission on prints?', 'Never. Customers pay you directly by UPI or cash. You only pay for the Pro plan if you choose it.'],
  ['Which printers work?', 'Any printer installed on your Windows PC (Mac and Linux via CUPS). Install SumatraPDF once for silent printing.'],
  ['Is my customers\' data safe?', 'Documents are private and only your shop can open them. They are deleted after printing or within 24 hours, and the code is public for anyone to audit.'],
  [`Is ${brand.name} the same as ${brand.formerName}?`, `Yes. ${brand.formerName} is now called ${brand.name}. Your shop, QR posters, settings and plan keep working; nothing to change.`],
  ['What happens when I reach the free limit?', `On the free plan, new uploads pause after ${PLAN_LIMITS.free} jobs in a month until the next month, or until you upgrade.`],
]

export default function Landing({ t }: { t: T }) {
  const jobs = recentJobs()
  return (
    <div className="landing">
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

      <section className="hero">
        <p className="eyebrow">{brand.tagline}</p>
        <h1>Customers print from their phone. No WhatsApp, no pen drives.</h1>
        <p className="muted">For xerox shops, cyber cafés and CSC centres.</p>
        <p className="lead">
          Put one QR code on your counter. Customers scan it, upload a PDF or photo, choose copies and colour, and the job
          appears on your PC, ready to print with one click.
        </p>
        <div className="row wrap">
          <a className="primary big link-btn" href={site.download}>
            Download for Windows (free)
          </a>
          <a className="secondary big link-btn" href="#pricing">
            See pricing
          </a>
        </div>
        <p className="muted small">
          Windows 10/11 · about 17 MB · no admin rights needed ·{' '}
          <a href={site.releases} target="_blank" rel="noopener">
            release notes
          </a>
        </p>
        <p className="muted small">Customer here? {t('homeScan')}</p>
      </section>

      <section className="steps">
        {[
          ['1', `Install ${brand.deskName}`, 'Create your shop and print your QR poster.'],
          ['2', 'Customer scans and uploads', 'From any phone, with no app or login.'],
          ['3', 'You press Print', 'The file is deleted automatically afterwards.'],
        ].map(([n, title, text]) => (
          <div key={n} className="step">
            <span className="step-num">{n}</span>
            <strong>{title}</strong>
            <span className="muted small">{text}</span>
          </div>
        ))}
      </section>

      <section className="features">
        {features.map(([title, text]) => (
          <div key={title} className="card">
            <h3>{title}</h3>
            <p className="muted small">{text}</p>
          </div>
        ))}
      </section>

      <section id="pricing" className="pricing">
        <h2 className="section-title">Simple pricing</h2>
        <div className="plans">
          <div className="card plan">
            <h3>Free</h3>
            <p className="price">₹0</p>
            <ul className="ticks">
              <li>{PLAN_LIMITS.free} print jobs a month</li>
              <li>Unlimited printers</li>
              <li>Private, auto-deleted files</li>
              <li>Hindi and English portal</li>
            </ul>
          </div>
          <div className="card plan featured">
            <h3>Pro</h3>
            <p className="price">
              {formatMoney(PRO_PRICE_PAISE.monthly)}
              <span className="muted small"> / month</span>
            </p>
            <p className="muted small">or {formatMoney(PRO_PRICE_PAISE.yearly)} / year (save 37%)</p>
            <ul className="ticks">
              <li>{PLAN_LIMITS.pro.toLocaleString('en-IN')} jobs a month</li>
              <li>UPI "Pay now" for customers, 0% commission</li>
              <li>Prices shown to customers</li>
              <li>Priority support</li>
            </ul>
          </div>
          <div className="card plan">
            <h3>Self-host</h3>
            <p className="price">Free</p>
            <ul className="ticks">
              <li>Run on your own servers</li>
              <li>MIT licence, no limits</li>
              <li>For chains and developers</li>
            </ul>
            <a href={site.github} target="_blank" rel="noopener">
              View source →
            </a>
          </div>
        </div>
        <p className="muted small center">Prices in Indian rupees. Cancel any time. Upgrade from inside the desktop app.</p>
      </section>

      <section className="faq">
        <h2 className="section-title">Questions</h2>
        {faqs.map(([q, a]) => (
          <details key={q} className="card">
            <summary>{q}</summary>
            <p className="muted small">{a}</p>
          </details>
        ))}
      </section>
    </div>
  )
}
