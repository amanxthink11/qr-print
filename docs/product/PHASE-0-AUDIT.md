# Phase 0 audit and baseline: QR Print → PrintMonk

| | |
|---|---|
| **Date** | 11 December 2026 |
| **Commit audited** | `7869a48` (master, clean working tree) |
| **Scope** | `apps/web`, `apps/desktop` (React and Rust/Tauri), `supabase/migrations`, `supabase/functions`, `tests`, `docs`, `.github/workflows`, `scripts` |
| **Rules of this phase** | Read-only. No rename, no architecture changes, no production data changes, no deploys, no releases. |

Severity scale:
- **Critical:** exploitable now, or causes data or money loss in normal operation.
- **High:** must fix before charging money or before the rebrand.
- **Medium:** fix soon, with a workaround available.
- **Low:** hardening or hygiene.

---

## 1. Baseline check results (run 11 Dec 2026)

| Check | Command | Result |
|---|---|---|
| Unit tests (TypeScript) | `npx vitest run` | ✅ **22 / 22 passed** (3 files: `jobRules`, `pdf`, `billing`) |
| Unit tests (Rust) | `cargo test` (MSVC toolchain) | ✅ **10 / 10 passed** |
| Lint (Rust) | `cargo clippy --all-targets` | ✅ 0 warnings |
| Typecheck, portal | `tsc --noEmit -p apps/web` | ✅ exit 0 |
| Typecheck, desktop | `tsc --noEmit -p apps/desktop` | ✅ exit 0 |
| Production build, portal | `npm run build -w apps/web` | ✅ index 474 kB (137 kB gzip), lazy `pdf` chunk 420 kB |
| Production build, desktop UI | `npm run build -w apps/desktop` | ✅ 906 kB (316 kB gzip). ⚠️ Vite reports a chunk larger than 500 kB |
| Dependency audit (production npm) | `npm audit --omit=dev` | ✅ 0 vulnerabilities |
| Dependency audit (Rust) | `cargo audit` | ⚪ **Not run**: `cargo-audit` is not installed |
| Third-party licence comments in the desktop bundle | search for `@license` in `apps/desktop/dist` | ❌ **None kept** (see L-2) |
| CI (GitHub Actions) | last runs on master | ✅ CI green. "Deploy Supabase" **skipped** (no `SUPABASE_ACCESS_TOKEN`). "Deploy portal" (Hostinger) **off** by design |

**Not covered by any automated test:**
- Edge Functions (no Deno tests)
- Row-level security and RPCs (no pgTAP tests)
- Both React user interfaces
- Realtime queue behaviour
- Razorpay billing
- UPI links on real phones
- The v0.2.0 installer
- macOS and Linux printing

**Manually verified earlier in this project (11 Dec 2026, on v0.1 development builds):**
- Live end-to-end flow: portal → `create-job` → upload → `submit-job` → Realtime queue → print on an HP Smart Tank → status.
- Anonymous access denied to every table, to file listing and to downloads.
- A wrong status token returns nothing.

---

## 2. Feature inventory

| Area | Feature | Status | Evidence |
|---|---|---|---|
| Portal | Shop page `/s/:id`, live/offline badge, accepting toggle respected | ✅ Implemented, manually tested | `apps/web/src/pages/ShopUpload.tsx` |
| Portal | Several PDFs and photos combined into one PDF on the phone (EXIF rotation, resize) | ✅ Implemented, unit-tested (pdf-lib parts) | `apps/web/src/lib/pdf.ts`, `files.ts`, `tests/pdf.test.ts` |
| Portal | Print options (copies, colour, duplex, paper, orientation), page count, price estimate | ✅ Implemented | `ShopUpload.tsx`, `jobRules.ts` |
| Portal | Status page by secret token (fragment), polling, recent jobs | ✅ Implemented, manually tested | `pages/JobStatus.tsx`, `lib/storage.ts` |
| Portal | UPI "Pay with UPI ₹X" link (Pro shops) | 🟡 Implemented, **untested on devices** | `JobStatus.tsx`, `jobRules.ts:upiPayLink` |
| Portal | Hindi and English | ✅ Implemented | `lib/i18n.ts` |
| Portal | Landing page, pricing, FAQ, Terms, Privacy, Refunds, Contact | ✅ Deployed | `pages/Landing.tsx`, `pages/Legal.tsx`, `site.ts` |
| Backend | `create-job`: validation, quota, IP and shop rate limits, signed upload | ✅ Deployed, partly manually tested | `supabase/functions/create-job/index.ts` |
| Backend | `submit-job`: PDF header and page-count check, reject and delete on failure | ✅ Deployed, manually tested (happy path) | `submit-job/index.ts` |
| Backend | `cleanup` + pg_cron every 10 minutes | 🟡 Deployed and scheduled, **run not observed** | `cleanup/index.ts`, `cron.sql.example` |
| Backend | Plans and quotas (Free 100, Pro 10,000) | 🟡 Deployed, **quota limit never reached in a test** | migration `20261212000000`, `create-job:60` |
| Backend | Razorpay `create-subscription` and `billing-webhook` | 🟠 Deployed but **switched off** (no keys). Never exercised | `create-subscription`, `billing-webhook` |
| Desktop | Login, shop setup, Realtime queue, sound, Done tab | ✅ Implemented, manually tested | `apps/desktop/src/components/*` |
| Desktop | Claim before printing, print through Rust, return to queue on failure | ✅ Implemented, manually tested (success path) | `lib/useJobQueue.ts`, `src-tauri/src/printing.rs` |
| Desktop | Auto-print (one automatic attempt per job) | 🟡 Implemented, **untested** | `useJobQueue.ts:185-193` |
| Desktop | Heartbeat in a Web Worker (survives minimising) | ✅ Implemented, manually tested (badge live) | `lib/useHeartbeat.ts`, `ticker.worker.ts` |
| Desktop | QR card, Print poster, Copy link | 🟡 Implemented, poster print **untested** | `components/QrCard.tsx`, `lib/poster.ts` |
| Desktop | Plan card, upgrade buttons, UPI settings | 🟡 In v0.2.0, **v0.2.0 never installed** | `PlanCard.tsx`, `SettingsPanel.tsx` |
| Desktop | Built-in SumatraPDF (v0.2.0) | 🟡 Built, **not tested installed** | `tauri.windows.conf.json`, `printing.rs:sumatra_candidates` |
| Desktop | macOS and Linux (CUPS `lp`) | ⚪ Code and unit tests only, never built | `printing.rs` (`lp_args`, `parse_lpstat`) |
| Ops | CI tests, typecheck, Rust | ✅ | `.github/workflows/ci.yml` |
| Ops | Portal deploys from Vercel's Git integration | ✅ | `apps/web/vercel.json` |
| Ops | Supabase deploy from GitHub | ⚪ Off (no token); deploys are done by hand with `scripts/setup-supabase.ps1` or the CLI | `deploy-supabase.yml` |
| Planned | Auto-update, code signing, error monitoring, LAN mode, end-to-end encryption, ID-card tool, "paid" marker, Business plan, custom SMTP | ⚪ Planned | `docs/04-business-model-and-roadmap.md` |

---

## 3. Flow trace: upload → validation → queue → claim → printing → status → deletion

| # | Step | Where | Notes |
|---|---|---|---|
| 1 | Files → one PDF on the phone | `apps/web/src/lib/files.ts`, `pdf.ts` | A single PDF passes through unchanged. 25 MB and 300 pages are checked on the phone, then again on the server. |
| 2 | `create-job` | `create-job/index.ts:28-130` | Validates input, checks the shop is accepting, **quota (`:60`)**, IP rate limit (`:80`), open-job cap (`:90`). Inserts `uploading` (`:98`) with a token hash and IP hash, then signs the upload URL (`:114`). |
| 3 | Upload | browser → Storage, signed URL | Private bucket, PDF MIME type, 25 MB limit set on the bucket. The MIME type is the *declared* type; the real content is checked in step 4. |
| 4 | `submit-job` | `submit-job/index.ts:41-66` | Downloads the file, checks the size (`:44`), `%PDF-` (`:46`), parses it (`:53`), counts pages (`:55-56`). Any failure rejects the job and deletes the file. Success: `uploading → pending` only (`:62`). |
| 5 | Queue | `useJobQueue.ts` | Realtime `postgres_changes` filtered by `shop_id` (filtered by RLS), plus a 60-second refetch and a refetch on window focus. |
| 6 | Claim | `useJobQueue.ts:119-125` | `update status='printing' where status='pending'` returning rows. Zero rows means another PC took it. |
| 7 | Print | `useJobQueue.ts:128-144`, `printing.rs:print_pdf`, `:391` | Downloads through a signed URL, sends raw bytes over IPC, checks the request and `%PDF-` again, writes a temp file (deleted on drop), runs SumatraPDF with a 180-second timeout (`:17`). Failure: `printing → pending` (`:143`). |
| 8 | Finish | `useJobQueue.ts:147-148` | `printing → printed`, then the file is removed. ⚠️ The status update result **isn't checked** (see M-4). |
| 9 | Status | `pages/JobStatus.tsx`, RPC `job_status_public` | Polls every 4 seconds until a final status; refreshes when the tab becomes visible again. |
| 10 | Deletion | `cleanup` + `jobs_needing_cleanup` (`init.sql:217-231`) | Printed or rejected jobs after 10 minutes (`:226`), uploads still in `uploading` after 1 hour (`:227`), anything past `expires_at` = 24 hours (`:84`). Metadata deleted after 30 days (`:253`). |

---

## 4. Findings by severity

### Critical
None found. No path was found that lets an unauthenticated party read, change or delete another party's data or documents.

### High

**H-1. A failed webhook update is permanently lost**
- **Where:** `supabase/functions/billing-webhook/index.ts:55-80`
- **Problem:** the event is inserted into `billing_events` **before** the shop update. If the update at `:79` fails, the function returns 500 and Razorpay retries, but the retry hits the unique `event_id` and returns `200 duplicate` (`:59`). The update is never applied, so a shop can pay and stay on Free.
- **Fix:** record the event and apply it in one transaction (a single RPC), or add `processed_at` and only treat an event as a duplicate once it has been processed.

**H-2. An earlier checkout is orphaned when a shop retries**
- **Where:** `create-subscription/index.ts:44-66`
- **Problem:** each click creates a new Razorpay subscription and **overwrites** `shops.razorpay_subscription_id` (`:64`). If an owner opens checkout twice and then pays the first link, the webhook can't match that subscription (`billing-webhook` matches only on the stored ID), so the shop pays and isn't upgraded.
- **Fix:** keep one row per subscription in a `shop_subscriptions` table and match on it, and reuse an existing `created` subscription rather than minting a new one.

**H-3. New shops can't confirm their accounts (production configuration)**
- **Problem:** Supabase's built-in email sender only delivers to members of the project's organization ([Supabase docs](https://supabase.com/docs/guides/auth/auth-smtp)). Any other shop owner never receives the confirmation email.
- **Fix:** set up custom SMTP (for example Resend with a verified domain), set the Site URL and redirect URLs, and add a "confirmed" landing page.
- Also verify the hosted Auth **Site URL**: the confirmation link the owner clicked opened a page that didn't load.

**H-4. The IP rate limit can be bypassed with a forged `X-Forwarded-For`**
- **Where:** `supabase/functions/_shared/http.ts:114-116`
- **Problem:** the code takes the **first** value of `X-Forwarded-For`, which the client controls if the proxy appends to it. A script can rotate that header and ignore the 15-per-10-minutes limit. The per-shop open-job cap (200) and the quota still bound the damage.
- **Fix:** take the last hop added by the platform, or the platform's trusted client-IP header. Confirm the header behaviour on Supabase Edge before changing.

**H-5. The rebrand would break shops unless done compatibly**
- **Problem:** see §6. Changing the Tauri `identifier` (`tauri.conf.json:5`) moves the app's data folder (`%LOCALAPPDATA%\org.qrprint.desk\EBWebView`). Every shop would be signed out and lose its printer settings, and the old app would stay installed. Changing the portal domain without keeping the old one breaks every printed QR poster.
- **Fix:** follow the compatibility rules in §6.

**H-6. No auto-update for installed desktop apps**
- **Problem:** there is no updater. Security fixes (including H-1 to H-4 on the client side), the rebrand, and changes to the desktop's allowed-URL list (`capabilities/default.json:11-14`) reach shops only if they reinstall by hand.
- **Fix:** add the Tauri updater with signed update artifacts **before** the rebrand ships.

### Medium

**M-1. Quota and rate-limit checks race**
- **Where:** `create-job/index.ts:60-98`
- **Problem:** the count and the insert happen in separate requests. Parallel uploads can go a little over the plan limit, or the per-IP limit.
- **Fix:** an atomic `create_job` RPC with `pg_advisory_xact_lock(hashtext(shop_id))`.

**M-2. Jobs stuck in `printing` until someone acts**
- **Where:** `useJobQueue.ts`
- **Problem:** if the app crashes or the PC loses its connection mid-print, the job stays `printing` until the owner presses "Back to queue". Otherwise cleanup expires it at 24 hours. The customer sees "Printing now" for a long time.
- **Fix:** add `claimed_at`, have cleanup return stale claims (for example older than 10 minutes) to `pending`, and cap attempts.

**M-3. "Printed" means "handed to Windows", not "on paper"**
- **Where:** `printing.rs:391-397`
- **Problem:** SumatraPDF exits as soon as the job is spooled. A printer that is offline, jammed or out of paper still reports success, so the job is marked printed and the file deleted. A reprint then needs the customer to upload again.
- **Fix:** query the Windows spooler status after spooling, or keep the file for a short window (for example 15 minutes) after printing, with a "Reprint" button.

**M-4. The result of the final status update isn't checked**
- **Where:** `useJobQueue.ts:147-148`
- **Problem:** if marking `printed` fails because of the network, the job stays `printing` but its file is still deleted. "Back to queue" then fails with "Could not download".
- **Fix:** only delete the file after `printed` is confirmed, and retry the status update.

**M-5. A webhook can leave a shop on unlimited Pro**
- **Where:** `billing-webhook/index.ts:70`
- **Problem:** when `current_end` is missing, `plan_expires_at` becomes `null`, which `effective_plan` treats as Pro forever. An out-of-order `activated` after `cancelled` can also re-extend Pro.
- **Fix:** always set a finite expiry, and ignore events older than the last one processed for that subscription.

**M-6. Third-party licence notices are not shipped**
- **Problem:** the desktop bundle keeps no `@license` comments (§1), and the installer has no notice file for npm packages (React, supabase-js, pdf-lib, qrcode and others; MIT or BSD) or Rust crates (Tauri, serde and others; MIT/Apache-2.0). Those licences require their notices to go with binary distributions.
- **Fix:** see §7 and L-2.

**M-7. The SumatraPDF GPLv3 obligations are only partly met**
- **Problem:** the GPL **text** is linked, not included (`LICENSE-SumatraPDF.txt:13`). See §7.

**M-8. Deploys are done by hand, so production can drift from git**
- **Where:** `.github/workflows/deploy-supabase.yml:39`
- **Problem:** "Deploy Supabase" is skipped, and functions and migrations are pushed from one PC. Nothing guarantees production matches `master`. At the time of this audit, every migration (4) and function (5) in the repo was applied by hand from this commit series.
- **Fix:** add the token secret, or a release checklist with a diff step.

**M-9. Supabase Free plan in production**
- **Problem:** the project pauses after about a week of low activity and has no backups.
- **Fix:** move to Pro before charging.

**M-10. Account deletion is a manual promise**
- **Problem:** the Privacy page promises deletion on request (DPDP), but there is no tool or procedure. The account, shop, jobs and storage would have to be removed by hand.
- **Fix:** an admin script or RPC, plus a documented runbook.

**M-11. Desktop UI bundle is 906 kB**
- **Problem:** one chunk (316 kB gzip). It loads from disk, so speed isn't an issue, but it slows hot-reload and hides dead code.
- **Fix:** lazy-load `pdf-lib`, `qrcode` and the poster code.

### Low

**L-1. Development-only addresses in the production CSP**
- **Where:** `tauri.conf.json:25`
- **Problem:** `127.0.0.1:54321` and `localhost:54321` are allowed in production builds.
- **Fix:** split the CSP by build profile.

**L-2. No automated licence collection**
- **Fix:** generate `THIRD_PARTY_NOTICES.txt` with `cargo about` and `license-checker` (or `rollup-plugin-license`) and bundle it as a resource.

**L-3. Shop links can be squatted**
- **Problem:** any signed-in user can claim any unused shop ID (for example `admin`, `support`, a competitor's name), and sign-up is open.
- **Fix:** a reserved-name list, plus throttling sign-ups.

**L-4. Pipe-buffer deadlock risk**
- **Where:** `printing.rs:209-224`
- **Problem:** `run_with_timeout` reads stdout and stderr only after the process exits. A helper that writes more than the pipe buffer would block until the timeout. SumatraPDF, `lp` and PowerShell `Get-Printer` write little.
- **Fix:** drain the pipes on threads.

**L-5. `.htaccess` is publicly served on Vercel**
- **Where:** `apps/web/public/.htaccess`
- **Problem:** it's meant for Hostinger, but every build ships it, and on Vercel it's served as a public file. Harmless content.
- **Fix:** keep it only in Hostinger builds.

**L-6. Missing assets are answered with `index.html`**
- **Where:** `apps/web/vercel.json`
- **Problem:** the catch-all rewrite serves `index.html` for missing `/assets/*` files, so a missing asset returns HTML instead of a 404.
- **Fix:** exclude `/assets/`.

**L-7. A cleanup secret is stored in plain text on this PC**
- **Where:** `supabase/cron.local.sql` (git-ignored) and inside `cron.job`
- **Fix:** move it to Supabase Vault (`vault.decrypted_secrets`) and delete the local file.

**L-8. Password minimum is enforced only in the app**
- **Problem:** the app asks for 8 characters (`Login.tsx`), but Supabase's server-side default is lower.
- **Fix:** set the server policy, and turn on leaked-password protection.

**L-9. Test data in production**
- **Problem:** the end-to-end test job ("Claude test") remains in shop `aman-singh`'s history. It is removed automatically after 30 days.

**L-10. `cargo-audit` not run**
- **Fix:** add it to CI.

---

## 5. Security review by area

| Area | Assessment |
|---|---|
| **RLS and grants** | ✅ Strong. Anonymous users have no table access, only two token-gated RPCs. Owners have column-level update grants. A trigger enforces legal status changes (`init.sql`). `plan` can't be changed by owners. `SECURITY DEFINER` functions use `search_path=''` with explicit `EXECUTE` grants. One gap: there is no automated RLS test suite, so a future migration could weaken it unnoticed (P1 item). |
| **File retention** | ✅ Private bucket, uploads only through signed URLs, owner-scoped read and delete. Deletion after print or reject, 1 hour for abandoned uploads, 24 hours maximum. ⚠️ Cleanup runs every 10 minutes, so the real maximum is about 24 h 10 m. The 24 h promise on the legal pages is close enough but should say "about". The cleanup run has never been observed (check the cron run history). |
| **Rate limits** | 🟡 IP limit (H-4), open-job cap per shop and monthly quota, all race-prone (M-1). There is no limit on sign-ups or shop creation (L-3). |
| **Job retries** | 🟡 Print failures return the job to the queue. Auto-print tries once per job. A stuck `printing` needs a human (M-2). A false "printed" deletes the file (M-3, M-4). |
| **Payment webhooks** | 🟠 Signature check correct (HMAC-SHA256 over the raw body, constant-time compare). Matching by stored subscription ID is correct. Idempotency is **broken on failure** (H-1). Events aren't ordered (M-5). Retries orphan subscriptions (H-2). |
| **Subscriptions** | 🟠 Never exercised end to end. No reconciliation job against the Razorpay API, no cancel-from-app, no invoices or receipts in the app. |
| **Printer failures** | 🟡 Timeouts, non-zero exits and SumatraPDF's stderr are surfaced on the job card. Spooler-level failures are invisible (M-3). A missing SumatraPDF shows a clear message in Settings. |
| **Secrets** | ✅ Publishable key only in clients; service role only in functions; secrets set with `supabase secrets` and generated without being printed. `.env` and `cron.local.sql` git-ignored. L-7. |
| **Desktop hardening** | ✅ Strict CSP (L-1 aside), `core:default` plus a URL-scoped opener, no shell or file-system plugins, Rust validates requests and rejects unknown fields. |

---

## 6. Rebrand compatibility risks (QR Print → PrintMonk)

The **database schema contains no brand names**: shop IDs, storage paths (`jobs/<shop>/<job>.pdf`), table, function and RPC names are all neutral. **No data migration is needed for the rebrand.** The risks are all identity, URL and stored-key risks:

| # | Item | Current value | Risk if changed | Rule |
|---|---|---|---|---|
| R-1 | Printed QR posters and shared links | `https://qr-print-omega.vercel.app/s/<shop>`, built into desktop builds from `VITE_PORTAL_URL` (`apps/desktop/src/lib/supabase.ts:6,60`) | Every poster already on a counter stops working | **Keep this domain and the `/s/:id` route working forever.** Add the new domain; 301-redirect old to new **only** with the full path kept, and only once the new domain serves the portal. |
| R-2 | Status links in customers' browsers | `/j/<uuid>#<token>` | In-flight jobs lose their status page | Keep the route and token format unchanged; redirects must keep the `#fragment`. Browsers keep it on a 301. |
| R-3 | Tauri `identifier` | `org.qrprint.desk` (`tauri.conf.json:5`) | New data folder: every shop signed out, settings lost, two apps installed | **Never change it.** It's invisible to users. |
| R-4 | `productName` and exe name | `QR Print Desk`, `qrprint-desk.exe` | The NSIS install folder, shortcuts and uninstall entry may change, so the old app may stay installed alongside the new one | Test a 0.2.0 → PrintMonk upgrade on a clean VM before release. If it installs side by side, add an uninstall-old step to the installer. |
| R-5 | Saved settings keys | `qrprint.desk.settings` (`apps/desktop/src/lib/settings.ts:10`), `qrprint.name`, `qrprint.recentJobs` (`apps/web/src/lib/storage.ts:4-5`), `qrprint.lang` (`i18n.ts:111`) | Shops lose printer choice and auto-print; customers lose their recent jobs and saved name | Keep the keys, or read the old key as a fallback and write the new one. Never drop the old one. |
| R-6 | Allowed URLs in installed desktop apps | `capabilities/default.json:11-14`: Razorpay, `github.com/amanxthink11/qr-print/*`, `qr-print-omega.vercel.app/*` | Old installs can't open new-domain or renamed-repo links | Ship the new allowed URLs (and the auto-updater, H-6) **before** moving links. GitHub redirects renamed repositories, but allow-list patterns are literal. |
| R-7 | Download links | `.../releases/latest/download/QR-Print-Desk-setup.exe` (`apps/web/src/site.ts:14`, README, docs) | The landing page's Download button breaks | Keep attaching the old asset name alongside the new one for at least a year. |
| R-8 | CORS for Edge Functions | `PORTAL_ORIGIN = https://qr-print-omega.vercel.app` (function secret) | Uploads from the new domain fail in the browser | Set `PORTAL_ORIGIN` to a comma list of **old and new** domains **before** switching DNS. |
| R-9 | Supabase Auth Site URL and redirect URLs | Needs checking (H-3) | Confirmation and reset emails point to the wrong host | Add the new domain to the allowed redirect URLs; keep the old one. |
| R-10 | GitHub repository name | `amanxthink11/qr-print` | Clones and links redirect, but the hard-coded allow-list (R-6), CI badges and docs links need care | Rename last, after R-6 ships, or don't rename. |
| R-11 | Razorpay | Plan names and descriptions; `notes.shop_name` | Cosmetic. Existing subscriptions keep working | Rename the plan display names only. |
| R-12 | Temp files and environment variable | `%TEMP%\qrprint-desk`, `QRPRINT_SUMATRA` (`printing.rs`) | Old temp folder no longer swept; anyone using the variable loses it | Keep reading the old variable and sweeping the old folder. |
| R-13 | Legal pages, poster text, emails | "QR Print" (`site.ts`, `Legal.tsx`, `poster.ts`) | The legal entity name must match the Razorpay/KYC name | Update together with the KYC name; keep "formerly QR Print" for a while. |

---

## 7. Licensing obligations

### QR Print / PrintMonk code
MIT (`LICENSE`). Rebranding doesn't change it. The copyright line "QR Print contributors" may stay or become "PrintMonk contributors". **Earlier copyright notices must be kept.**

### Bundled SumatraPDF 3.6.1 (`SumatraPDF.exe`) and MuPDF (`libmupdf.dll`)
- **Licences:** SumatraPDF is **GPLv3**. MuPDF, inside `libmupdf.dll`, is **AGPLv3** (Artifex).
- **How it's used:** both are shipped **unmodified** and run as a **separate process** through the command line (`printing.rs`). That is generally treated as "mere aggregation" (GPLv3 §5), so the MIT licence of PrintMonk is not affected. Keep it that way: **do not link SumatraPDF or MuPDF into the app.**

**What must be done when distributing the installer:**

| Obligation (GPLv3 §4 and §6; the same for AGPLv3) | Status |
|---|---|
| Keep the copyright notices | ✅ In `LICENSE-SumatraPDF.txt` |
| **Give every recipient a copy of the licence text** | ❌ **Linked, not included.** Bundle `COPYING` (GPLv3) and the AGPLv3 text in `sumatra/` |
| Provide the Corresponding Source for the **exact version**, or a written offer valid 3 years | 🟡 A written offer plus a generic repository link. Point to the exact tag (SumatraPDF `3.6.1` release source) and archive a copy of that source tarball, so the offer can be honoured even if upstream moves |
| Don't add further restrictions | ✅ None |
| AGPLv3 §13 (network use) | Not triggered: MuPDF isn't offered to users over a network |
| Say the binaries are unmodified | 🟡 Implied; state it explicitly |

**Other third-party notices (M-6):** npm packages (MIT, ISC, BSD) and Rust crates (MIT / Apache-2.0) require their notices to go with the binary. This is currently missing.

**Installer reproducibility:** the SumatraPDF binaries are copied from the build PC's install (`scripts/prepare-sumatra.ps1`). That is fine for compliance if the version is recorded, but a CI release build should fetch a pinned, checksum-verified copy.

---

## 8. Feature-preservation regression checklist

Run this before every release, and for every Phase 1 change. It's also in [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md).

**Customer portal**
- [ ] `/s/<shop>` loads the shop name and the correct live/offline and accepting state. An unknown shop shows "Shop not found".
- [ ] Upload one PDF: the original bytes are kept and the page count is correct.
- [ ] Upload several photos (including a sideways phone photo): one PDF, the right way up.
- [ ] Mix PDF and photos: pages in order.
- [ ] Files over 25 MB or 300 pages: friendly error before upload, and the server rejects them too.
- [ ] Every option (copies, colour, duplex, paper, orientation) shows up correctly on the desktop card.
- [ ] Price estimate is correct when the shop has prices.
- [ ] Status page moves through waiting → printing → printed / rejected (with the reason) / expired.
- [ ] Status link without its token, or with a wrong one: "not found".
- [ ] Hindi/English toggle remembered. Recent jobs listed on `/`.
- [ ] Pro shop with a UPI ID: Pay button opens a UPI app with the right payee and amount (test on Android and iOS).
- [ ] Old links still work: `qr-print-omega.vercel.app/s/<shop>` and `/j/<id>#<token>`.

**Backend**
- [ ] Anonymous: reading or writing `shops`, `print_jobs` or `billing_events`, listing or downloading files, `my_shop_billing`, `shop_heartbeat` all fail with 401/42501.
- [ ] `create-job`: unknown shop 404, paused shop 409, bad input 400, quota reached 402, rate limit 429.
- [ ] `submit-job`: a non-PDF or damaged file is rejected **and the file deleted**.
- [ ] `cleanup`: 401 without the secret. A cron run deletes printed files after 10 minutes and expires jobs after 24 hours (check `cron.job_run_details`).
- [ ] Owner can't update `plan` or `plan_expires_at` (expect a permission error).
- [ ] Owner can't make illegal status changes (for example `printed → pending`).

**Desktop**
- [ ] Fresh install: no admin prompt; SumatraPDF found in the `sumatra\` folder.
- [ ] Upgrade from the previous version: **still signed in, printer settings and auto-print kept**, only one app installed.
- [ ] Sign up, sign in, shop setup, sign out.
- [ ] A new upload appears in under 2 seconds with a chime; still within a minute after the window was minimised.
- [ ] Print (black and white, colour to the colour printer, duplex, copies) produces correct paper output.
- [ ] Printer offline or unplugged: an error is shown and the job goes back to the queue (and see M-3).
- [ ] Two PCs on the same shop: a job prints exactly once.
- [ ] Reject with a reason: the customer sees the reason and the file is deleted.
- [ ] Back to queue on a stale `printing` job.
- [ ] Auto-print on: new jobs print once; a failed one isn't retried in a loop.
- [ ] Accepting toggle reflected on the portal.
- [ ] Online badge on the portal stays green while the app is minimised for 10 minutes.
- [ ] QR card shows the correct URL. Poster prints. Copy link works.
- [ ] Plan card shows usage. Upgrade opens checkout (once billing is on). UPI settings save and are validated.

**Billing (once switched on, in Razorpay test mode)**
- [ ] Monthly and yearly checkout → webhook → Pro within 1 minute; the desktop card updates.
- [ ] Repeated webhook delivery is idempotent; a failed update is retried successfully (H-1).
- [ ] Two checkouts opened, the first one paid → still upgraded (H-2).
- [ ] Cancel → Pro until the period ends, then Free.
- [ ] Bad signature → 401.

**Ops**
- [ ] `npm test`, `npm run typecheck`, `cargo test`, `cargo clippy`, `npm audit` all green.
- [ ] Production migrations and functions match the release commit.
- [ ] The landing page's Download button downloads the newest installer.

---

## 9. Readiness for Phase 1

**Verdict: ready to start Phase 1, with conditions.**

The core product (upload, validation, queue, claim, print, status, deletion) works and has been verified, and the security model is sound. Nothing critical blocks development.

Conditions:
1. **Before charging money:** H-1, H-2, M-5, H-3 and M-9, plus a full test-mode billing run.
2. **Before shipping the PrintMonk name:**
   - H-6 (auto-update) is released to the installed base first.
   - The §6 rules are followed: the identifier stays the same, the old domain and its routes stay, CORS lists both domains, the allow-list is updated, and the old download asset is kept.
3. **Before the next installer release:** the §7 licence fixes (GPL/AGPL texts, pinned source, third-party notices).

The proposed migrations and the order of work are in [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md).
