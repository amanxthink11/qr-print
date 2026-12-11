// Terms, privacy, refund and contact pages.
// These are a starting template written for this product, not legal advice:
// have them reviewed before relying on them commercially.
import type { ReactNode } from 'react'
import { PLAN_LIMITS } from '@rules'
import { site } from '../site'

export type { LegalPage } from '../lib/routes'
import type { LegalPage } from '../lib/routes'

const contactBlock = (
  <ul className="plain-list">
    <li>
      <strong>{site.legalName}</strong>
    </li>
    {site.address && <li>{site.address}</li>}
    <li>
      Email: <a href={`mailto:${site.email}`}>{site.email}</a>
    </li>
    {site.phone && <li>Phone: {site.phone}</li>}
  </ul>
)

const pages: Record<LegalPage, { title: string; body: ReactNode }> = {
  terms: {
    title: 'Terms of Service',
    body: (
      <>
        <p>
          {site.product} was previously called {site.formerName}. These terms apply to the hosted {site.product} service (the customer upload portal, the {site.deskName} app and
          the cloud backend), run by {site.legalName} ("we"). By creating a shop account or uploading a document you
          agree to them.
        </p>
        <h2>The service</h2>
        <p>
          {site.product} lets print shops ("shops") receive documents from their customers through a QR code and print
          them. Shops are independent businesses. They set their own prices, and are responsible for the printing,
          services and payments they give their customers.
        </p>
        <h2>Shop accounts and plans</h2>
        <ul>
          <li>You must give accurate details and keep your login secure. You are responsible for activity on your account.</li>
          <li>
            The Free plan includes {PLAN_LIMITS.free} jobs per calendar month. Pro is a paid subscription with a fair-use
            limit of {PLAN_LIMITS.pro.toLocaleString('en-IN')} jobs per month, billed monthly or yearly in advance
            through our payment partner.
          </li>
          <li>Subscriptions renew automatically until cancelled. Cancelling stops future renewals. Pro stays active until the end of the paid period.</li>
          <li>We may change prices with at least 30 days' notice. Changes apply from your next renewal.</li>
        </ul>
        <h2>Acceptable use</h2>
        <p>
          You must not use the service to upload, print or share unlawful content, material you have no right to copy,
          or malware, or to overload, probe or interfere with the service. We may suspend accounts that break these
          rules or the law.
        </p>
        <h2>Payments between customers and shops</h2>
        <p>
          Customers pay shops directly, for example through a UPI link. We are not a party to these payments, do not
          receive or hold the money, and take no commission. Disputes about a print or a payment are between the
          customer and the shop.
        </p>
        <h2>Availability and liability</h2>
        <p>
          We work to keep the service available and secure, but provide it "as is" without guarantees of uninterrupted
          operation. To the extent the law allows, our total liability to a shop is limited to the subscription fees it
          paid us in the 3 months before the claim. We are not liable for indirect losses or lost profits.
        </p>
        <h2>Open source</h2>
        <p>
          The software is open source under the MIT licence. These terms cover only the hosted service we operate, not
          copies of the software you run yourself.
        </p>
        <h2>Termination</h2>
        <p>
          You can stop using the service and ask us to delete your account at any time. We may end the service with 30
          days' notice, refunding any unused prepaid period.
        </p>
        <h2>Governing law</h2>
        <p>These terms are governed by the laws of India. Courts in India have exclusive jurisdiction.</p>
      </>
    ),
  },
  privacy: {
    title: 'Privacy Policy',
    body: (
      <>
        <p>
          This policy explains how {site.legalName} handles personal data in the hosted {site.product} service, in line
          with India's Digital Personal Data Protection Act, 2023.
        </p>
        <h2>What we collect</h2>
        <ul>
          <li>
            <strong>Customers (people uploading documents):</strong> the name you enter, the document, your print
            options, and a salted hash of your IP address for abuse prevention. You do not need an account.
          </li>
          <li>
            <strong>Shops:</strong> email address, shop name, optional prices and UPI ID, subscription status, and
            usage counts.
          </li>
          <li>
            <strong>Payments:</strong> subscription payments are processed by Razorpay. We never see or store card or
            bank details.
          </li>
        </ul>
        <h2>How long we keep it</h2>
        <ul>
          <li>
            Uploaded documents are deleted automatically after printing or rejection (normally within about 10
            minutes), unfinished uploads after an hour, and everything else about 24 hours after upload. Deletion runs
            automatically every 10 minutes.
          </li>
          <li>Job details (customer name, file name, options) are deleted after 30 days.</li>
          <li>
            Subscription records (payment and subscription ids, amounts, dates; no card, bank, e-mail or phone details)
            are kept as long as needed for accounting and tax purposes.
          </li>
          <li>
            Server logs contain no document contents, customer names or IP addresses and are kept by our hosting
            providers for a limited period. Database backups made by our database provider can contain job details for a
            limited period after deletion; documents themselves are not part of database backups.
          </li>
          <li>Shop account data is kept while the account exists and deleted on request.</li>
        </ul>
        <h2>Who can see it</h2>
        <p>
          Only the shop you send a document to can open it. Documents are stored in a private bucket and accessed through
          short-lived links. We use these processors: Supabase (database and storage), Vercel (website hosting) and
          Razorpay (subscription billing). We do not sell personal data or use it for advertising.
        </p>
        <h2>Your rights</h2>
        <p>
          You can ask us to access, correct or erase your personal data, or withdraw consent, by writing to the
          grievance officer below. We reply within 30 days.
        </p>
        <h2>Grievance officer</h2>
        <ul className="plain-list">
          <li>{site.grievanceOfficer ?? `Grievance Officer, ${site.legalName}`}</li>
          <li>
            Email: <a href={`mailto:${site.email}`}>{site.email}</a>
          </li>
          {site.address && <li>{site.address}</li>}
        </ul>
      </>
    ),
  },
  refunds: {
    title: 'Cancellation and Refund Policy',
    body: (
      <>
        <h2>Subscriptions (Pro plan)</h2>
        <ul>
          <li>You can cancel at any time from the payment link or by emailing us. Cancellation stops the next renewal.</li>
          <li>Pro stays active until the end of the period you have paid for. We do not refund part of a period.</li>
          <li>
            If you were charged twice, or charged after cancelling, write to us within 7 days. We refund confirmed errors
            in full to the original payment method within 5 to 7 working days.
          </li>
          <li>If we cannot provide the service for a prolonged period through our own fault, we refund the unused part of your period.</li>
        </ul>
        <h2>Prints and payments to shops</h2>
        <p>
          Payments you make to a print shop, for example by UPI, go directly to that shop. Ask the shop about refunds for
          prints. We do not receive these payments and cannot refund them.
        </p>
        <h2>Delivery</h2>
        <p>
          {site.product} is a software service. Nothing is shipped. Pro is activated automatically, usually within a
          minute of successful payment.
        </p>
      </>
    ),
  },
  contact: {
    title: 'Contact us',
    body: (
      <>
        <p>Questions, support, billing or privacy requests: we usually reply within one working day.</p>
        {contactBlock}
        <p>
          Found a bug or a security issue? Open an issue on{' '}
          <a href={site.github} target="_blank" rel="noopener">
            GitHub
          </a>
          . For security issues, email us instead of posting publicly.
        </p>
      </>
    ),
  },
}

export default function Legal({ page }: { page: LegalPage }) {
  const { title, body } = pages[page]
  return (
    <article className="legal stack">
      <h1>{title}</h1>
      <p className="muted small">Last updated: {site.lastUpdated}</p>
      {body}
    </article>
  )
}
