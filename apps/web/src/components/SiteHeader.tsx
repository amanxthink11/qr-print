import { useState } from 'react'
import { brand } from '@brand'
import type { SiteContent } from '../marketing/content'
import { site } from '../site'
import Logo from './Logo'
import { Icon, Link } from './ui'

interface Props {
  c: SiteContent
  languageLabel: string
  onToggleLanguage: () => void
  currentPath: string
  /** Customer pages (/s, /j) get a minimal header: no marketing navigation. */
  minimal?: boolean
}

export default function SiteHeader({ c, languageLabel, onToggleLanguage, currentPath, minimal }: Props) {
  const [open, setOpen] = useState(false)
  const links: [string, string][] = [
    ['/features', c.nav.features],
    ['/how-it-works', c.nav.how],
    ['/pricing', c.nav.pricing],
    ['/docs', c.nav.docs],
  ]

  return (
    <header className="site-header">
      <a className="skip-link" href="#main">
        {c.nav.skip}
      </a>
      <div className="container header-row">
        <Link href="/" className="brand" aria-label={`${brand.name} home`}>
          <Logo size={30} />
          <span>{brand.name}</span>
        </Link>

        {!minimal && (
          <nav
            className={`main-nav${open ? ' open' : ''}`}
            aria-label="Main"
            id="main-nav"
            // close the mobile menu after a link is chosen
            onClick={e => (e.target as HTMLElement).closest('a') && setOpen(false)}
          >
            <ul role="list">
              {links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} aria-current={currentPath === href ? 'page' : undefined}>
                    {label}
                  </Link>
                </li>
              ))}
              <li className="nav-download">
                <a className="btn btn-primary btn-sm" href={site.download}>
                  <Icon name="download" size={16} />
                  <span>{c.nav.download}</span>
                </a>
              </li>
            </ul>
          </nav>
        )}

        <div className="header-tools">
          <button type="button" className="lang-toggle" onClick={onToggleLanguage} lang={languageLabel === 'English' ? 'en' : 'hi'}>
            <Icon name="globe" size={16} />
            <span>{languageLabel}</span>
          </button>
          {!minimal && (
            <button
              type="button"
              className="menu-toggle"
              aria-expanded={open}
              aria-controls="main-nav"
              onClick={() => setOpen(o => !o)}
            >
              <span className="sr-only">{open ? c.nav.close : c.nav.menu}</span>
              <span className={`burger${open ? ' x' : ''}`} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
