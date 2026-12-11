// Website pages. All copy comes from ./content (English and Hindi).
import { brand } from '@brand'
import {
  ButtonLink,
  Card,
  CheckList,
  Container,
  Faq,
  FeatureGrid,
  Icon,
  Link,
  NumberedList,
  PageHero,
  Screenshot,
  Section,
  Steps,
} from '../components/ui'
import type { Lang } from '../lib/i18n'
import { usePageMeta } from '../lib/meta'
import type { MarketingPage, UseCaseSlug } from '../lib/routes'
import { jobLink, recentJobs } from '../lib/storage'
import { site } from '../site'
import { CtaBand, PricingCards, PrintOptions, Showcase, Trust, UseCaseGrid } from './blocks'
import { content, repoDoc, type SiteContent } from './content'

interface PageProps {
  lang: Lang
}

function useContent(lang: Lang, key: MarketingPage | 'home' | 'notFound', path: string, noindex?: boolean): SiteContent {
  const c = content[lang]
  usePageMeta({ ...c.meta[key], path, lang, noindex })
  return c
}

function RecentPrints({ lang }: { lang: Lang }) {
  // Customers who already sent a job see their links first (unchanged behaviour).
  const jobs = typeof window === 'undefined' ? [] : recentJobs()
  if (jobs.length === 0) return null
  return (
    <Container>
      <div className="ds-card recent">
        <h2>{lang === 'hi' ? 'आपके हाल के प्रिंट' : 'Your recent prints'}</h2>
        <ul role="list">
          {jobs.map(j => (
            <li key={j.jobId}>
              <Link href={jobLink(j.jobId, j.token)}>{j.fileName}</Link>
              <span className="muted small"> · {j.shopName}</span>
            </li>
          ))}
        </ul>
      </div>
    </Container>
  )
}

export function Home({ lang }: PageProps) {
  const c = useContent(lang, 'home', '/')
  return (
    <>
      <RecentPrints lang={lang} />
      <section className="hero">
        <Container>
          <div className="hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">{c.hero.eyebrow}</p>
              <h1>{c.hero.title}</h1>
              <p className="lead">{c.hero.lead}</p>
              <div className="hero-actions">
                <ButtonLink href={site.download} size="lg" icon="download">
                  {c.hero.primary}
                </ButtonLink>
                <ButtonLink href="/how-it-works" variant="secondary" size="lg">
                  {c.hero.secondary}
                </ButtonLink>
              </div>
              <p className="hero-meta">{c.hero.meta}</p>
              <p className="hero-customer">
                <Icon name="qr" size={18} />
                <span>{c.hero.customer}</span>
              </p>
            </div>
            <div className="hero-visual">
              <Screenshot
                src="/screenshots/desk-dashboard.jpg"
                alt={c.showcase.deskAlt}
                width={1122}
                height={812}
                priority
              />
              <div className="hero-phone">
                <Screenshot
                  src="/screenshots/portal-upload-en.jpg"
                  alt={c.showcase.phoneAlt}
                  width={750}
                  height={1624}
                  device="phone"
                  priority
                />
              </div>
            </div>
          </div>
        </Container>
      </section>

      <Section id="how" eyebrow={c.steps.eyebrow} title={c.steps.title}>
        <Steps items={c.steps.items} />
      </Section>

      <Showcase c={c} />

      <Section id="features" eyebrow={c.benefits.eyebrow} title={c.benefits.title}>
        <FeatureGrid items={c.benefits.items} />
      </Section>

      <PrintOptions c={c} />
      <UseCaseGrid c={c} />
      <Trust c={c} />

      <Section id="pricing" eyebrow={c.pricing.eyebrow} title={c.pricing.title}>
        <PricingCards c={c} />
      </Section>

      <Section id="faq" eyebrow={c.faq.eyebrow} title={c.faq.title} tone="white">
        <Faq items={c.faq.items} />
      </Section>

      <CtaBand c={c} />
    </>
  )
}

export function Features({ lang }: PageProps) {
  const c = useContent(lang, 'features', '/features')
  const p = c.pages.features
  return (
    <>
      <PageHero eyebrow={brand.tagline} title={p.title} lead={p.lead} />
      <Section>
        <FeatureGrid items={c.benefits.items} headingLevel={2} />
      </Section>
      <Section tone="white">
        <div className="split">
          <Card className="pad-lg">
            <h2 className="h3">{p.deskTitle}</h2>
            <CheckList items={p.desk} />
          </Card>
          <Card className="pad-lg">
            <h2 className="h3">{p.portalTitle}</h2>
            <CheckList items={p.portal} />
          </Card>
        </div>
      </Section>
      <PrintOptions c={c} />
      <Showcase c={c} />
      <CtaBand c={c} />
    </>
  )
}

export function HowItWorks({ lang }: PageProps) {
  const c = useContent(lang, 'how-it-works', '/how-it-works')
  const p = c.pages.how
  return (
    <>
      <PageHero eyebrow={c.steps.eyebrow} title={p.title} lead={p.lead} />
      <Section>
        <Steps items={c.steps.items} headingLevel={2} />
      </Section>
      <Section tone="white">
        <div className="split">
          <Card className="pad-lg">
            <h2 className="h3">{p.shopTitle}</h2>
            <NumberedList items={p.shop} />
          </Card>
          <Card className="pad-lg">
            <h2 className="h3">{p.customerTitle}</h2>
            <NumberedList items={p.customer} />
          </Card>
        </div>
      </Section>
      <Section title={p.fileTitle}>
        <Card className="pad-lg">
          <NumberedList items={p.file} />
        </Card>
      </Section>
      <Showcase c={c} />
      <CtaBand c={c} />
    </>
  )
}

export function Pricing({ lang }: PageProps) {
  const c = useContent(lang, 'pricing', '/pricing')
  return (
    <>
      <PageHero eyebrow={c.pricing.eyebrow} title={c.pages.pricing.title} lead={c.pages.pricing.lead} />
      <Section>
        <PricingCards c={c} withCompare headingLevel={2} />
      </Section>
      <Section eyebrow={c.faq.eyebrow} title={c.faq.title} tone="white">
        <Faq items={c.faq.items} />
      </Section>
      <CtaBand c={c} />
    </>
  )
}

export function Download({ lang }: PageProps) {
  const c = useContent(lang, 'download', '/download')
  const p = c.pages.download
  return (
    <>
      <PageHero eyebrow={brand.tagline} title={p.title} lead={p.lead}>
        <ButtonLink href={site.download} size="lg" icon="download">
          {p.button}
        </ButtonLink>
        <ButtonLink href={site.releases} variant="secondary" size="lg">
          {p.notes}
        </ButtonLink>
      </PageHero>
      <Section>
        <div className="split">
          <Card className="pad-lg">
            <h2 className="h3">{p.stepsTitle}</h2>
            <NumberedList items={p.steps} />
          </Card>
          <div className="stack-lg">
            <Card className="pad-lg">
              <h2 className="h3">{p.reqTitle}</h2>
              <CheckList items={p.req} />
            </Card>
            <Card className="pad-lg">
              <h2 className="h3">{p.upgradeTitle}</h2>
              <p>{p.upgrade}</p>
            </Card>
          </div>
        </div>
      </Section>
      <Section tone="white">
        <div className="split">
          <Card className="pad-lg">
            <h2 className="h3">{p.otherTitle}</h2>
            <p>{p.other}</p>
            <Link href={`${site.github}/blob/master/docs/deploy-vercel.md`} className="text-link">
              {c.footer.selfHost} →
            </Link>
          </Card>
          <Card className="pad-lg">
            <h2 className="h3">{p.includedTitle}</h2>
            <p>{p.included}</p>
          </Card>
        </div>
      </Section>
    </>
  )
}

export function Security({ lang }: PageProps) {
  const c = useContent(lang, 'security', '/security')
  const p = c.pages.security
  return (
    <>
      <PageHero eyebrow={c.trust.eyebrow} title={p.title} lead={p.lead} />
      <Section>
        <div className="grid grid-2">
          {p.sections.map(s => (
            <Card key={s.title} className="pad-lg">
              <h2 className="h3">{s.title}</h2>
              <CheckList items={s.points} />
            </Card>
          ))}
        </div>
        <div className="ds-card pad-lg limits">
          <h2 className="h3">{p.limitsTitle}</h2>
          <p>{p.limits}</p>
        </div>
      </Section>
      <CtaBand c={c} />
    </>
  )
}

export function Docs({ lang }: PageProps) {
  const c = useContent(lang, 'docs', '/docs')
  const p = c.pages.docs
  return (
    <>
      <PageHero eyebrow={c.nav.docs} title={p.title} lead={p.lead} />
      <Section>
        <div className="split">
          <Card className="pad-lg">
            <h2 className="h3">{p.quickTitle}</h2>
            <NumberedList items={p.quick} />
            <ButtonLink href={site.download} icon="download">
              {c.nav.download}
            </ButtonLink>
          </Card>
          <ul className="grid grid-2 docs-cards" role="list">
            {p.cards.map(card => (
              <li key={card.title} className="ds-card feature">
                <span className="icon-badge">
                  <Icon name={card.icon} />
                </span>
                <h3>
                  <Link href={repoDoc(card.path)}>{card.title}</Link>
                </h3>
                <p>{card.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <p className="section-foot">
          <Link href={repoDoc('docs/README.md')} className="text-link">
            {p.all} →
          </Link>
        </p>
      </Section>
    </>
  )
}

export function UseCase({ lang, slug }: PageProps & { slug: UseCaseSlug }) {
  const c = content[lang]
  const u = c.useCases.find(x => x.slug === slug)!
  usePageMeta({ title: `${u.title} · ${brand.name}`, description: u.intro, path: `/use-cases/${slug}`, lang })
  return (
    <>
      <PageHero eyebrow={u.name} title={u.title} lead={u.intro}>
        <ButtonLink href={site.download} size="lg" icon="download">
          {c.useCaseCta}
        </ButtonLink>
        <ButtonLink href="/how-it-works" variant="secondary" size="lg">
          {c.hero.secondary}
        </ButtonLink>
      </PageHero>
      <Section>
        <div className="split">
          <Card className="pad-lg">
            <h2 className="h3">{c.useCasePains}</h2>
            <ul className="pains" role="list">
              {u.pains.map(t => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </Card>
          <Card className="pad-lg">
            <h2 className="h3">{c.useCaseHelps}</h2>
            <CheckList items={u.helps} />
          </Card>
        </div>
      </Section>
      <Section eyebrow={c.steps.eyebrow} title={c.steps.title} tone="white">
        <Steps items={c.steps.items} />
      </Section>
      <Trust c={c} />
      <CtaBand c={c} />
    </>
  )
}

export function NotFound({ lang }: PageProps) {
  const c = useContent(lang, 'notFound', '/404', true)
  return (
    <PageHero title={c.pages.notFound.title} lead={c.pages.notFound.lead}>
      <ButtonLink href="/">{c.pages.notFound.home}</ButtonLink>
    </PageHero>
  )
}
