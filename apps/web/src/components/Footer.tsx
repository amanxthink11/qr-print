import { navigate } from '../lib/router'
import { site } from '../site'

const links: [string, string][] = [
  ['/#pricing', 'Pricing'],
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
  ['/refunds', 'Refunds'],
  ['/contact', 'Contact'],
]

export default function Footer() {
  return (
    <footer className="footer">
      <nav className="footer-links">
        {links.map(([href, label]) => (
          <a
            key={href}
            href={href}
            onClick={e => {
              if (href.startsWith('/#')) return
              e.preventDefault()
              navigate(href)
            }}
          >
            {label}
          </a>
        ))}
        <a href={site.github} target="_blank" rel="noopener">
          GitHub
        </a>
      </nav>
      <p className="muted small">
        © 2026 {site.product} (formerly {site.formerName}). Open source under the MIT licence.
      </p>
    </footer>
  )
}
