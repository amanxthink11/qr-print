import { brand } from '@brand'
import type { SiteContent } from '../marketing/content'
import { site } from '../site'
import Logo from './Logo'
import { Link } from './ui'

export default function SiteFooter({ c, minimal }: { c: SiteContent; minimal?: boolean }) {
  const legal: [string, string][] = [
    ['/terms', c.footer.terms],
    ['/privacy', c.footer.privacy],
    ['/refunds', c.footer.refunds],
    ['/contact', c.footer.contact],
  ]

  if (minimal) {
    return (
      <footer className="site-footer site-footer-minimal">
        <div className="container footer-bottom">
          <span>
            {brand.name} · {brand.tagline}
          </span>
          <nav aria-label="Legal">
            {legal.map(([href, label]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    )
  }

  const columns: { title: string; links: [string, string][] }[] = [
    {
      title: c.footer.product,
      links: [
        ['/features', c.nav.features],
        ['/how-it-works', c.nav.how],
        ['/pricing', c.nav.pricing],
        ['/download', c.nav.download],
        ['/security', c.footer.security],
      ],
    },
    { title: c.footer.useCases, links: c.useCases.map(u => [`/use-cases/${u.slug}`, u.name] as [string, string]) },
    {
      title: c.footer.resources,
      links: [
        ['/docs', c.nav.docs],
        [site.github, c.footer.github],
        [site.releases, c.footer.releases],
        [`${site.github}/blob/master/docs/deploy-vercel.md`, c.footer.selfHost],
      ],
    },
    { title: c.footer.legal, links: legal },
  ]

  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand">
          <Link href="/" className="brand" aria-label={`${brand.name} home`}>
            <Logo size={28} />
            <span>{brand.name}</span>
          </Link>
          <p>{c.footer.blurb}</p>
          <p>
            <a href={`mailto:${site.email}`}>{site.email}</a>
          </p>
        </div>
        {columns.map(col => (
          <nav key={col.title} aria-label={col.title} className="footer-col">
            <h2>{col.title}</h2>
            <ul role="list">
              {col.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href}>{label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container footer-bottom">
        <span>{c.footer.copyright}</span>
      </div>
    </footer>
  )
}
