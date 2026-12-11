// PrintMonk design-system primitives. Styling lives in styles.css under
// "Design system". Components stay presentational and SSR-safe (no window
// access during render) so tests can render them with react-dom/server.
import type { ReactNode } from 'react'
import { navigate } from '../../lib/router'
import type { IconName, Item } from '../../marketing/content'
import Icon from './Icon'

export { Icon }

/** Internal links use client-side navigation; external links open normally. */
export function Link({
  href,
  className,
  children,
  external,
  ...rest
}: {
  href: string
  className?: string
  children: ReactNode
  external?: boolean
  'aria-label'?: string
  'aria-current'?: 'page' | undefined
}) {
  const isExternal = external ?? /^https?:/.test(href)
  return (
    <a
      href={href}
      className={className}
      {...(isExternal ? { target: '_blank', rel: 'noopener' } : {})}
      onClick={e => {
        if (isExternal || href.startsWith('#') || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        navigate(href)
      }}
      {...rest}
    >
      {children}
    </a>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'light'

export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  icon,
  children,
}: {
  href: string
  variant?: ButtonVariant
  size?: 'md' | 'lg'
  icon?: IconName
  children: ReactNode
}) {
  return (
    <Link href={href} className={`btn btn-${variant} btn-${size}`}>
      {icon && <Icon name={icon} size={18} />}
      <span>{children}</span>
    </Link>
  )
}

export function Container({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return <div className={`container${narrow ? ' container-narrow' : ''}`}>{children}</div>
}

export function Section({
  id,
  eyebrow,
  title,
  intro,
  tone = 'plain',
  children,
  headingLevel = 2,
}: {
  id?: string
  eyebrow?: string
  title?: string
  intro?: string
  tone?: 'plain' | 'white' | 'navy'
  children?: ReactNode
  headingLevel?: 1 | 2
}) {
  const H = headingLevel === 1 ? 'h1' : 'h2'
  return (
    <section id={id} className={`section section-${tone}`} aria-labelledby={id && title ? `${id}-title` : undefined}>
      <Container>
        {(eyebrow || title || intro) && (
          <header className="section-head">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {title && <H id={id ? `${id}-title` : undefined}>{title}</H>}
            {intro && <p className="lead">{intro}</p>}
          </header>
        )}
        {children}
      </Container>
    </section>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`ds-card ${className}`}>{children}</div>
}

export function FeatureGrid({ items, columns = 3, headingLevel = 3 }: { items: Item[]; columns?: 2 | 3 | 4; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <ul className={`grid grid-${columns}`} role="list">
      {items.map(item => (
        <li key={item.title} className="ds-card feature">
          <span className="icon-badge">
            <Icon name={item.icon} />
          </span>
          <H className="h3">{item.title}</H>
          <p>{item.text}</p>
        </li>
      ))}
    </ul>
  )
}

export function Steps({ items, headingLevel = 3 }: { items: Item[]; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <ol className="steps-row" role="list">
      {items.map((item, i) => (
        <li key={item.title} className="step-card">
          <span className="step-index" aria-hidden="true">
            {i + 1}
          </span>
          <span className="icon-badge">
            <Icon name={item.icon} />
          </span>
          <H className="h3">{item.title}</H>
          <p>{item.text}</p>
        </li>
      ))}
    </ol>
  )
}

export function CheckList({ items, columns = 1 }: { items: string[]; columns?: 1 | 2 }) {
  return (
    <ul className={`checklist${columns === 2 ? ' checklist-2' : ''}`} role="list">
      {items.map(text => (
        <li key={text}>
          <Icon name="check" size={18} className="check-icon" />
          <span>{text}</span>
        </li>
      ))}
    </ul>
  )
}

export function NumberedList({ items }: { items: string[] }) {
  return (
    <ol className="numbered" role="list">
      {items.map((text, i) => (
        <li key={text}>
          <span className="num" aria-hidden="true">
            {i + 1}
          </span>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  )
}

/** A real product screenshot in a device frame. Width/height prevent layout shift. */
export function Screenshot({
  src,
  alt,
  caption,
  width,
  height,
  device = 'desktop',
  priority,
}: {
  src: string
  alt: string
  caption?: string
  width: number
  height: number
  device?: 'desktop' | 'phone'
  priority?: boolean
}) {
  return (
    <figure className={`shot shot-${device}`}>
      <div className="shot-frame">
        {device === 'desktop' && (
          <div className="shot-bar" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          {...(priority ? { fetchPriority: 'high' as const } : {})}
        />
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}

export function Faq({ items }: { items: [string, string][] }) {
  return (
    <div className="faq-list">
      {items.map(([q, a]) => (
        <details key={q} className="ds-card faq-item">
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  )
}

export function PageHero({ eyebrow, title, lead, children }: { eyebrow?: string; title: string; lead?: string; children?: ReactNode }) {
  return (
    <section className="page-hero">
      <Container>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {lead && <p className="lead">{lead}</p>}
        {children && <div className="hero-actions">{children}</div>}
      </Container>
    </section>
  )
}
