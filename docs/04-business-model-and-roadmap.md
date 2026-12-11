# Business model and roadmap

## Model: open core plus hosted service

| Option | Who it's for | Price |
|---|---|---|
| **Self-host** | Developers, chains, institutions, governments | Free forever (MIT licence) |
| **Hosted: Free** | A shop trying it out, or a small shop | ₹0, 100 jobs a month |
| **Hosted: Pro** | Busy shops | **₹199 a month** or **₹1,499 a year** (about 37% off), 10,000 jobs a month (fair use) |
| **Hosted: Business** *(planned)* | Multi-branch shops, CSC networks | about ₹499 a month: branches, staff logins, reports, custom domain |

### Why this model
- **Open source builds trust.** The product handles identity documents. A shop, a CSC network or an auditor can read exactly what happens to them. Open source also brings contributors, translations and goodwill for free.
- **Most shops won't self-host.** They want an installer and a QR code, which is what the hosted service sells: convenience, uptime, updates and support.
- **Priced inside the existing market.** Competitors charge ₹99 to ₹999 a month (see [Problem and market](01-problem-and-market.md#competitors)). ₹199 a month sits at the low-middle, below WhatsApp-bot products and above bare queue tools.
- **The free tier is real.** 100 jobs a month is enough for a shop to rely on PrintMonk and feel the difference. Shops that get busy upgrade.
- **The paid feature saves time every day.** Pro's headline is **UPI payment straight to the shop with the amount filled in**, which ends "how much? ... which UPI?" at every job.

### No commission
- **Customers pay shops directly by UPI.** PrintMonk never holds the money.
- **For shops,** "0% commission" is a promise competitors also make. Matching it removes an objection.
- **For PrintMonk,** not handling customer money keeps it out of the RBI payment-aggregator rules and their licensing, escrow and reconciliation.
- **The only revenue is the subscription,** which is simple and honest.

### Collecting subscriptions
- **Razorpay Subscriptions** with UPI AutoPay or cards: a hosted checkout, no setup fee, about 2% per transaction plus the subscription add-on (confirm current rates with Razorpay).
- **Implemented** in `create-subscription` and `billing-webhook`. It switches on when the Razorpay keys and plan IDs are set as function secrets. See [Architecture → Payments](03-architecture-and-security.md#payments).

### Running costs
| Item | Plan | Approximate cost |
|---|---|---|
| Supabase (database, storage, functions) | Free to start; **Pro** once shops pay (no pausing, daily backups) | $25 a month plus usage |
| Vercel (portal and website) | Hobby or Pro | $0 to $20 a month |
| Transactional email (account confirmation, password reset) | e.g. Resend free tier (3,000 a month) | $0 to start |
| Code-signing certificate (removes the SmartScreen warning) | e.g. Azure Trusted Signing or an OV certificate | about $10 a month, or $100 to $400 a year |
| Domain | — | about ₹1,000 a year |

Storage stays small because files are deleted within 24 hours. The main variable cost is bandwidth for uploads and downloads.

## Go-to-market
1. **Seed:** 10 to 20 shops near colleges, courts and stations, set up in person. Collect testimonials.
2. **Content:** short Hindi YouTube and Instagram videos, such as "Stop sharing your WhatsApp number at the xerox shop", with an installation walkthrough.
3. **Communities:** CSC VLE (village-level entrepreneur) groups, cyber café owner groups on WhatsApp, Telegram and Facebook.
4. **The poster is the advert.** Every QR poster on a counter is seen by every customer. Add a small "Get PrintMonk for your shop" line on the free plan.
5. **Referral:** one free Pro month for each shop referred that stays active.
6. **SEO:** landing pages for "QR printing software for xerox shop", "cyber café print from phone", and their Hindi equivalents.
7. **Open source:** a Show HN or Product Hunt launch, and tutorials for self-hosting.

## Roadmap

### Done (v0.2)
- Secure cloud upload-to-print: a private bucket, auto-deletion, token-protected status, server-side validation and rate limits.
- PrintMonk Desk for Windows: live queue, claim before printing, silent printing with built-in SumatraPDF, QR poster, prices.
- Customer portal in Hindi and English, with photos turned into a PDF on the phone and print options.
- Plans and quotas, Razorpay billing (waiting for keys), UPI pay-to-shop.
- Website: landing page, pricing, Terms, Privacy (DPDP), Refund and Contact pages.
- CI, tests, deployment from GitHub to Vercel, and Supabase deploy scripts.

### Before charging (launch blockers)
- [ ] Razorpay account (KYC), plans and webhook; test a real payment end to end.
- [ ] Custom SMTP for authentication emails. Supabase's default sender only mails members of the project's organization.
- [ ] Postal address and a named grievance officer on the legal pages; a legal review.
- [ ] Supabase Pro plan (no pausing, backups).

### Next (v0.3)
- [ ] Desktop **auto-update** (Tauri updater, signed and published from GitHub Releases).
- [ ] **Code-signed** installer.
- [ ] **Error monitoring** (for example Sentry) for portal, functions and desktop.
- [ ] **Custom domain** for the portal and QR codes.
- [ ] **"Paid" marker** on jobs: the shop ticks it after checking the UPI payment, plus a daily total.
- [ ] Full GPL licence text bundled with SumatraPDF.

### Later
- [ ] **LAN mode:** works on shop Wi-Fi with no internet, using a pairing token in the QR code.
- [ ] **End-to-end encryption:** the phone encrypts with the shop's public key, so the server stores only ciphertext.
- [ ] **ID-card tool:** auto-crop front and back of a card onto one A4 sheet (CR80 size).
- [ ] **Page ranges and PDF preview** in the portal.
- [ ] **Business plan:** several branches, staff accounts, monthly reports and invoices.
- [ ] **Publish installers for macOS and Linux** (the printing code already supports CUPS).
- [ ] **"Appear as a network printer"** (IPP Everywhere / AirPrint) for walk-in laptops.
- [ ] More languages: Marathi, Bengali, Tamil, Telugu, Gujarati.

## Metrics to watch
- **Activation:** a shop is created and prints its first job within 24 hours.
- **Weekly active shops,** and jobs per shop per week.
- **Free → Pro conversion,** and how many free shops hit the 100-job limit.
- **Churn:** Pro subscriptions cancelled per month.
- **Reliability:** print failure rate, and time from upload to the job appearing in the queue.
