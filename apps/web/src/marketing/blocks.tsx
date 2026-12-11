// Marketing sections shared by several pages.
import { brand } from '@brand'
import { ButtonLink, CheckList, Container, FeatureGrid, Icon, Link, Screenshot, Section } from '../components/ui'
import { site } from '../site'
import type { SiteContent } from './content'

export function Showcase({ c }: { c: SiteContent }) {
  return (
    <Section id="product" eyebrow={c.showcase.eyebrow} title={c.showcase.title} tone="white">
      <div className="showcase">
        <Screenshot
          src="/screenshots/desk-dashboard.jpg"
          alt={c.showcase.deskAlt}
          caption={c.showcase.deskCaption}
          width={1122}
          height={812}
        />
        <div className="showcase-phones">
          <Screenshot
            src="/screenshots/portal-upload-en.jpg"
            alt={c.showcase.phoneAlt}
            caption={c.showcase.phoneCaption}
            width={750}
            height={1624}
            device="phone"
          />
          <Screenshot
            src="/screenshots/portal-upload-hi.jpg"
            alt={c.showcase.phoneHiAlt}
            caption={c.showcase.phoneHiCaption}
            width={375}
            height={812}
            device="phone"
          />
        </div>
      </div>
    </Section>
  )
}

export function PrintOptions({ c }: { c: SiteContent }) {
  return (
    <Section id="options" eyebrow={c.options.eyebrow} title={c.options.title}>
      <div className="ds-card pad-lg">
        <CheckList items={c.options.items} columns={2} />
      </div>
    </Section>
  )
}

export function UseCaseGrid({ c }: { c: SiteContent }) {
  return (
    <Section id="use-cases" eyebrow={c.useCasesSection.eyebrow} title={c.useCasesSection.title} tone="white">
      <ul className="grid grid-4" role="list">
        {c.useCases.map(u => (
          <li key={u.slug} className="ds-card feature use-case">
            <span className="icon-badge">
              <Icon name={u.icon} />
            </span>
            <h3>{u.name}</h3>
            <p>{u.short}</p>
            <Link href={`/use-cases/${u.slug}`} className="text-link" aria-label={`${c.useCasesSection.more}: ${u.name}`}>
              {c.useCasesSection.more} →
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function Trust({ c }: { c: SiteContent }) {
  return (
    <Section id="security" eyebrow={c.trust.eyebrow} title={c.trust.title} tone="navy">
      <FeatureGrid items={c.trust.items} columns={4} />
      <p className="section-foot">
        <Link href="/security" className="text-link on-dark">
          {c.trust.link} →
        </Link>
      </p>
    </Section>
  )
}

export function PricingCards({ c, withCompare, headingLevel = 3 }: { c: SiteContent; withCompare?: boolean; headingLevel?: 2 | 3 }) {
  const [free, pro, self] = c.pricing.plans
  const H = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <>
      <div className="grid grid-3 pricing-grid">
        {c.pricing.plans.map(plan => (
          <div key={plan.name} className={`ds-card plan-card${plan.featured ? ' plan-featured' : ''}`}>
            <H className="h3">{plan.name}</H>
            <p className="plan-price">
              {plan.price}
              {plan.period && <span className="plan-period"> {plan.period}</span>}
            </p>
            {plan.note && <p className="muted small">{plan.note}</p>}
            <CheckList items={plan.features} />
            {plan === self && (
              <Link href={`${site.github}/blob/master/docs/deploy-vercel.md`} className="text-link">
                {c.pricing.selfHostLink} →
              </Link>
            )}
          </div>
        ))}
      </div>
      <p className="notice-inline">{c.pricing.payNote}</p>
      <p className="muted small center">{c.pricing.footnote}</p>
      {withCompare && (
        <div className="table-wrap">
          <table className="compare">
            <caption>{c.pricing.compare}</caption>
            <thead>
              <tr>
                <th scope="col">{c.pricing.tableFeature}</th>
                <th scope="col">{free.name}</th>
                <th scope="col">{pro.name}</th>
                <th scope="col">{self.name}</th>
              </tr>
            </thead>
            <tbody>
              {c.pricing.compareRows.map(([label, ...cells]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {cells.map((cell, i) => (
                    <td key={i}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function CtaBand({ c }: { c: SiteContent }) {
  return (
    <section className="cta-band" aria-labelledby="cta-title">
      <Container>
        <h2 id="cta-title">{c.cta.title}</h2>
        <p>{c.cta.text}</p>
        <div className="hero-actions">
          <ButtonLink href={site.download} variant="light" size="lg" icon="download">
            {c.cta.primary}
          </ButtonLink>
          <ButtonLink href="/docs" variant="ghost" size="lg">
            {c.cta.secondary}
          </ButtonLink>
        </div>
        <p className="cta-meta">{c.hero.meta}</p>
      </Container>
    </section>
  )
}

export const brandName = brand.name
