# Phase 2: website and customer portal redesign

| | |
|---|---|
| **Date** | 12 December 2026 |
| **Base commit** | `ae8f89e` (Phase 1 rebrand) |
| **Status** | Implemented and verified locally. **Not deployed.** |
| **Stack** | React 19, Vite 8, TypeScript. **No new dependencies.** |

## What was built

### Design system
- **Tokens** (in `styles.css`): primary `#2563EB`, navy `#0F172A`, background `#F8FAFC`, white cards, success `#10B981`. Success uses `#047857` for text, for WCAG AA contrast.
- **Layout and type:** container widths, section spacing, shadows, type scale.
- **Accessibility and motion:** focus rings, a skip link, a `prefers-reduced-motion` fallback.
- **Reusable components** (`src/components/ui/`):
  - `Link` (client-side navigation for internal links), `ButtonLink` (4 variants, 2 sizes), `Container`, `Section`;
  - `Card`, `FeatureGrid`, `Steps`, `CheckList`, `NumberedList`;
  - `Screenshot` (desktop and phone frames, fixed width and height so nothing jumps while loading);
  - `Faq` (native `<details>`), `PageHero`;
  - `Icon`: 19 inline SVG icons, no icon library.
- **`SiteHeader`:**
  - logo, Features, How it works, Pricing, Docs, a Download button and the language toggle;
  - a mobile menu that closes after you tap a link;
  - on customer pages, a minimal version with logo and language only.
- **`SiteFooter`:**
  - Product, Use cases, Resources and Legal columns, the support email, and "formerly QR Print";
  - on customer pages, a minimal version with the legal links.

### Pages and routes
| Route | Content |
|---|---|
| `/` | Hero ("Your customers scan. You print." / "Scan. Upload. Print."), real app screenshots, 3 steps, benefits, printing options, 4 use cases, security and open-source trust, Free / Pro / Self-hosted pricing, FAQ, final download section |
| `/features` | All shop-app and customer-page features, printing options, screenshots |
| `/how-it-works` | Steps for the shop and the customer, plus "what happens to the file" |
| `/pricing` | Plan cards, comparison table, FAQ |
| `/download` | Download button, requirements, install steps, SmartScreen note, upgrading from QR Print Desk, other systems, bundled SumatraPDF notice |
| `/security` | Documents, access control, checks and limits, payments, desktop app, open source, and **what PrintMonk does not do** (no end-to-end encryption) |
| `/docs` | Quick start for shops, plus links to the repository docs |
| `/use-cases/xerox-shops`, `/csc-centres`, `/cyber-cafes`, `/stationery-shops` | The problem, how PrintMonk helps, steps, trust, call to action |
| `/terms`, `/privacy`, `/refunds`, `/contact` | Existing legal pages, unchanged content, new layout |
| anything else | A not-found page, with `noindex` |
| **`/s/:shopId`, `/j/:jobId#token`** | **Unchanged customer upload and status pages**, with a minimal header and footer |

### Behaviour and performance changes
- **Customer pages load separately:** `pages/Portal.tsx` is lazy-loaded, so website visitors never download the Supabase client or pdf-lib. The main bundle went from **474 kB to 314 kB** (95 kB gzip); the portal chunk is 230 kB and is fetched only on `/s` and `/j`.
- **Missing configuration:** the "configuration missing" check moved from `App` into the portal entry, with the same message on the same pages.
- **Unknown paths** now show a not-found page instead of the home page. `/s/<invalid>` and `/j/<not-a-uuid>` also show not-found; valid customer links are unaffected.
- **Customer routes are matched first.** A shop named `pricing` still gets `/s/pricing`.

### Bilingual content
- **One file for all copy:** `src/marketing/content.ts` holds every page in **English and Hindi**, with the same structure (enforced by a test).
- **Prices and limits** come from the shared backend rules (`@rules`), so the site can't drift from the backend.
- **Language switching:** the header toggle switches the whole site and the customer pages. The choice is stored under the unchanged `qrprint.lang` key.
- **English-only parts:** the legal pages, and the repository docs that `/docs` links to.

### SEO
- **Per-route metadata** (`lib/meta.ts`): title, description, canonical URL, Open Graph tags, `<html lang>`, and robots (`noindex` on customer and not-found pages).
- **Base metadata** in `index.html`: description, canonical, Open Graph and Twitter tags, and **SoftwareApplication JSON-LD** (price ₹0, MIT licence, no ratings).
- **`robots.txt`** blocks `/s/` and `/j/`. **`sitemap.xml`** lists the 15 website pages.

### Honesty rules (checked by tests)
- **Screenshots are real:** captured from PrintMonk Desk and the live customer page for the shop `aman-singh`. They are in `public/screenshots/`.
- **No testimonials, ratings, or user or shop counts.**
- **Nothing on the roadmap is presented as available** (auto-update, LAN mode, offline, macOS/Linux apps, ID-card tool).
- **"End-to-end" appears only in the "what PrintMonk does not do" note.**
- **Pro:** a visible note says online payments are being activated; until then, upgrades are by email.

## Verification (12 Dec 2026)

| Check | Result |
|---|---|
| `npx vitest run` | ✅ **88 / 88**: 37 before, plus 3 new files |
| `tsc --noEmit` (portal, desktop) | ✅ both pass |
| `vite build` (portal, desktop) | ✅ both pass |
| Visual review in a browser (production build) | ✅ Desktop (1280 px) and mobile (375 px), English and Hindi, mobile menu, customer page, not-found. Screenshots below |

**What the 3 new test files cover:**
- **`tests/site.test.ts`** (43 tests):
  - every website path, and that customer routes take precedence;
  - unknown paths go to not-found;
  - **all 15 pages server-rendered in both languages**, checking: exactly one `h1`, no skipped heading levels, legal links present, alt text on every image, and every internal link resolving to a real page;
  - the honesty rules above, plus the compare table showing the real limits;
  - Hindi and English with the same structure;
  - the sitemap matching the routes, and `robots.txt` blocking customer pages.
- **`tests/portal-workflow.test.ts`** (8 tests):
  - the create → upload → submit order, and that the job and its secret token come back;
  - server messages shown for quota, upload and invalid-file failures;
  - saved name and recent jobs (kept under the old storage keys, newest first, 10 at most, last 24 hours);
  - the token kept only in the `#fragment`.

**Lighthouse 12** (local production build, `vite preview`):

| Page | Mobile perf / a11y / best / SEO | Desktop perf / a11y / best / SEO | CLS |
|---|---|---|---|
| `/` | 97 / 100 / 100 / 100 (LCP 2.6 s) | 100 / 100 / 100 / 100 | 0 |
| `/features` | 100 / 100 / 100 / 100 | 100 / 100 / 100 / 100 | 0 |
| `/how-it-works` | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 | 0 |
| `/pricing` | 100 / 100 / 100 / 100 | 100 / 100 / 100 / 100 | 0 |
| `/download` | 100 / 100 / 100 / 100 | 100 / 100 / 100 / 100 | 0 |
| `/security` | 100 / 100 / 100 / 100 | 100 / 100 / 100 / 100 | 0 |
| `/use-cases/csc-centres` | 100 / 100 / 100 / 100 | 100 / 100 / 100 / 100 | 0 |
| `/s/aman-singh` | 97 / 100 / 100 / **66** | 96 / 100 / 100 / **66** | 0 |

- **SEO 66 on the customer page is intended:** it is marked `noindex` and blocked in `robots.txt`, because these links are private.
- **Issues found and fixed during the review:**
  - a heading-order problem on Pricing, Features and How it works;
  - a layout shift on the customer page (CLS 0.29 → 0);
  - the compare table missing "10,000" for Pro;
  - the mobile menu staying open after navigation.
- **Lab conditions:** these scores come from a local build. Production numbers depend on Vercel and the network.

### Screenshots of the new site
In [`phase-2/`](phase-2/):
1. `01-home-hero-desktop.jpg`
2. `02-home-real-app-showcase.jpg`
3. `03-home-print-options-use-cases.jpg`
4. `04-home-security-section.jpg`
5. `05-home-mobile.jpg`
6. `06-mobile-menu.jpg`
7. `07-home-mobile-hindi.jpg`
8. `08-customer-page-hindi-minimal-header.jpg`
9. `09-not-found-hindi-footer.jpg`

## ⚠️ Incident during testing: production rows created
- **What happened:** the first run of the new workflow test created **4 rows in production** (`print_jobs`, shop `aman-singh`, customer "Asha", status `uploading`, 11:03 UTC). No files were uploaded.
- **Cause:** supabase-js returns a new `functions` object on every access, so the test's spy never applied. Vitest had also loaded the repository `.env`, which points at production.
- **Fix:**
  - the Supabase module is now fully mocked;
  - `vitest.config.ts` no longer loads `.env`;
  - `tests/setup.ts` blocks **all** network access in tests.
  - Re-running confirmed no new rows (still 4).
- **Impact:** the rows are invisible in PrintMonk Desk. When cleanup marks them `expired` (after 1 hour), they **count towards the monthly free quota** (4 of 100 for that shop).
- **Proposed cleanup (awaiting approval):** delete the 4 rows by ID:
  - `74a6e997-518e-47b6-a9c0-1b121d54bc23`
  - `8e21c085-0aac-46e0-a227-425957332b6f`
  - `e0285376-85a1-4262-b785-9a48858801b8`
  - `4b5bba4f-efd3-417c-ae4d-a38638732fa8`

## Changed files
- **New:**
  - `apps/web/src/components/ui/{index.tsx,Icon.tsx}`, `components/SiteHeader.tsx`, `components/SiteFooter.tsx`
  - `src/marketing/{content.ts,blocks.tsx,pages.tsx}`, `src/lib/meta.ts`, `src/pages/Portal.tsx`
  - `public/{robots.txt,sitemap.xml,screenshots/*}`
  - `tests/{site,portal-workflow}.test.ts`, `tests/setup.ts`
  - this report and `phase-2/*`
- **Changed:**
  - `apps/web/src/App.tsx` (shell, lazy portal), `lib/routes.ts` (website routes, not-found)
  - `styles.css` (design system; portal styles kept), `index.html` (SEO)
  - `vitest.config.ts` (no `.env`, setup file), `tests/rebrand.test.ts` (not-found instead of home for invalid paths)
- **Removed:** `src/pages/Landing.tsx` and `src/components/Footer.tsx`, replaced by the new pages and footer.
- **Unchanged:**
  - `ShopUpload.tsx`, `JobStatus.tsx`, `lib/api.ts`, `lib/storage.ts`, `lib/pdf.ts`, `lib/files.ts`, `Legal.tsx` content;
  - all of Supabase (schema, functions, authentication, billing) and the desktop app.

## Remaining items
1. **Not deployed.** Pushing `master` makes Vercel publish it.
2. **The 4 production test rows** need your decision (above).
3. **The Hindi screenshot** is 375 px wide (the others are 2×); it's fine at the size shown, but it could be recaptured sharper.
4. **The legal pages are English only** (as before). The docs that `/docs` links to are English.
5. **Screenshots show your real shop** ("Aman Singh"). Replace them with a demo shop if you prefer not to show it.
6. **Search-engine visibility:** the site is a single-page app with one `index.html`. Per-route meta tags are set in the browser, which Google renders, but some crawlers only read the initial HTML. Static pre-rendering could be added later without new runtime dependencies.
7. **Not run:** Lighthouse on production, and tests on real iOS or Android devices.

## Completion
**About 92% of the Phase 2 scope.**
- **Done:** every requested section, route, component and test, and the Lighthouse runs.
- **Left:** deployment (needs approval), and the device and production checks in items 6 and 7.
