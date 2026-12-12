# PrintMonk launch-readiness audit (Phase 6)

Audit date: 12 December 2026. Scope: Phases 0 to 5 compared with the original QR Print functionality.

Legend:
- **Verified**: checked in this audit, with the evidence named.
- **Partly**: some of it checked.
- **Not verified**: could not be checked; nothing is assumed.
- **Blocked**: needs something only the owner can provide.

No hardware result below is inferred. If a row says "not run", it was not run.

> **Update, 12 December 2026 (pre-pilot validation):** the real installer and real-printer results, the cleanup-timeout diagnosis, two newly found production bugs and the remaining blockers are in **§6 onwards**. §6 supersedes the older rows marked "(see §6)".

## Decision

| Scope | Decision |
|---|---|
| **Invite-only free pilot (10 to 20 shops)** | **CONDITIONAL GO**, once the blockers in §8 are closed. |
| Public launch / paid Pro (Razorpay on) | **NO-GO** until the blockers in §4 are closed. |

**Pilot readiness: about 78%** (after the 12 December production deploy, §9). **Overall completion toward a paid public launch: about 65%.**
- Code, automated tests and documentation: about 90% done.
- Hardware: the first real-printer pass is done on Windows 10.
- Payments, signing, deployment and legal details: about 30% done.

## 1. Evidence by requirement

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Unit, integration, typecheck, Rust and build checks | **Verified** | See §1a. |
| 2 | Existing QR links, accounts, job records, desktop upgrade | **Partly** | See §1b. |
| 3 | Customer upload, live queue, printing, rejection, status, cleanup | **Partly** | See §1c. |
| 4 | Windows 10 and 11 | **Not verified** | See §1d. |
| 5 | Signed installer and auto-update | **Blocked** | Installer is unsigned (`Get-AuthenticodeSignature`: NotSigned). No code-signing certificate and no updater key pair exist. Exact steps are in `docs/operations/RELEASE.md` §3–4. |
| 6 | SumatraPDF GPL redistribution | **Partly** | See §1e. |
| 7 | Razorpay subscriptions in sandbox | **Blocked** | See §1f. |
| 8 | SMTP, legal pages, grievance contact, backup, monitoring, privacy | **Partly** | See §1g. |
| 9 | Download links, artifacts, versioning, rollback | **Partly** | See §1h. |
| 10 | Pilot onboarding guide | **Done** | `docs/product/PILOT-PLAN.md` |
| 11 | Metric definitions | **Done** | `docs/product/PILOT-PLAN.md` §5, with SQL. Some metrics need new instrumentation, as listed there. |
| 12 | This document and the pilot plan | **Done** | |

### 1a. Automated checks (requirement 1)

Run on this PC on 12 December 2026:
- `vitest`: **274/274 passed**, 16 files. This includes the database integration tests on the real migrations in PGlite.
- `tsc` for web and desktop: clean.
- `vite build` for web and desktop: OK.
- `deno check` on the 6 Edge Functions: clean.
- `cargo test`: **37/37 passed**.
- `cargo clippy --all-targets -- -D warnings`: clean.

### 1b. QR links, accounts, jobs and desktop upgrade (requirement 2)

**Production, read-only, 12 December 2026:**
- 1 shop, whose id passes the id rule.
- 2 auth users: 1 confirmed and 1 **unconfirmed** (see requirement 8).
- 6 jobs: 5 printed and 1 rejected, with 0 files still stored.
- Migrations applied: `20261209`, `20261211`, `20261212`. **Phases 4 and 5 are not deployed.**
- The live `/s/aman-singh` page loads the shop card through the anonymous RPC, viewed in a browser.

**Upgrade test.** `tests/db-upgrade.test.ts` (9 tests) builds the exact production schema, loads v0.2.0-style data, then applies the two pending migrations. It checks that all of these keep working:
- the shop id and QR link, prices and plan;
- every job;
- old `/j/:id#token` links;
- the v0.2.0 desktop status flow;
- the v0.2.0 create-job insert;
- legacy billing rows (marked processed).

**Desktop upgrade.**
- The identifier `org.qrprint.desk` is unchanged (test-enforced).
- Old settings load (test).
- The NSIS hook removes an old "QR Print Desk" install without deleting app data (Phase 1).
- **An in-place upgrade of an installed 0.2.0 to 0.3.0 was not run** on a real machine.

### 1c. End-to-end flows (requirement 3)

**Logic is tested** with mocks and the database:
- upload validation;
- the print lifecycle and failure classes;
- duplicate protection;
- rejection and status transitions;
- cleanup and retention;
- payments.

**Production end to end:**
- v0.2.0 was exercised earlier by the owner ("It printed", 11 December 2026). Production rows confirm 5 printed and 1 rejected job, all files cleaned.
- **The Phase 3 to 5 code has never run end to end** against a real backend. No local Supabase stack was available (Docker is not installed), and production lacks the migrations.

### 1d. Windows 10 and 11 (requirement 4)

**Windows 10 Pro (this PC):**
- builds, unit tests and the dev app UI (Phase 3 screenshots);
- printers present include an HP Smart Tank 580-590 (WSD) and Microsoft virtual printers.

**Not run:**
- any print from the 0.3.0 build;
- the hardware matrix H1–H11;
- page ranges;
- the two-sided test;
- preview under the release CSP.

**Windows 11:** no machine available. **Not tested.**

### 1e. SumatraPDF and the GPL (requirement 6)

**Done:**
- SumatraPDF 3.6.1 is unmodified, shipped as a separate program (aggregate).
- The licence notice is inside the installer.
- The notice now names the exact version and source tag (`3.6.1rel`, confirmed to exist on GitHub).
- It includes a 3-year written offer for the source.
- `prepare-sumatra.ps1` refuses a version mismatch and prints the SHA-256.

**Missing:**
- (a) The **full GPLv3 and AGPLv3 texts** are not in the installer, only links. Both licences require giving recipients a copy.
- (b) The source offer depends on `support@amanxthink11.com` working (see requirement 8).
- (c) Release notes should record the binary hash.

This is not legal advice. Have a lawyer confirm the aggregate reading for MuPDF (AGPL).

### 1f. Razorpay (requirement 7)

No Razorpay test keys or webhook secret are configured (production secret list checked by name only).

**Tested locally:**
- webhook signature;
- duplicate, out-of-order and failure-retry logic (12 database tests + 6 unit tests).

**Never run against Razorpay**, even in test mode:
- `create-subscription`;
- hosted checkout;
- UPI AutoPay mandate;
- real webhook delivery and retries;
- cancellation, halt and renewal.

Test plan: `PILOT-PLAN.md` §7.

### 1g. SMTP, legal, contact, backup, monitoring, privacy (requirement 8)

**Legal pages:**
- Terms, Privacy and Refunds pages are live (HTTP 200, rendered).
- **The Grievance Officer shows no name, address or phone** ("Grievance Officer, PrintMonk"). The site config has `address`, `phone` and `grievanceOfficer` set to null.
- Indian e-commerce and IT rules expect a named officer, contact details and a geographic address.

**SMTP: not verified.**
- Production auth email settings could not be read with read-only access.
- One production user is unconfirmed, which is consistent with confirmation e-mails not arriving.
- Supabase's built-in SMTP only delivers to project team members and is heavily rate-limited, so **custom SMTP is needed** for sign-up confirmations and password resets.

**Support mailbox:** whether `support@amanxthink11.com` receives mail is **not verified**.

**Backup:** Free plan, so no downloadable backups. A manual encrypted-dump procedure is documented (RUNBOOK §2). Nothing has been taken yet.

**Monitoring:** the Phase 4 alerts and `ops-health` are **not deployed**.
- In production, 8 of the last 36 cleanup calls timed out (pg_net's 5 s limit). Phase 4's 60 s timeout is not applied yet.
- Retention is still met: 0 files are stored.

**Privacy disclosures:** the updated retention and logging text is in code, **not deployed**.

### 1h. Downloads, artifacts, versioning and rollback (requirement 9)

**Download link:**
- `releases/latest/download/QR-Print-Desk-setup.exe` returns 200 (17.4 MB, v0.2.0).
- GitHub releases v0.1.0 and v0.2.0 are published.

**Local release candidate:**
- 0.3.0, rebuilt from the current code (unsigned, **not published**).
- Hash: see the RC row in §2.

**Versioning and rollback:**
- Versioning policy, release order and the rollback for every part are in `docs/operations/RELEASE.md`.
- The database rollbacks are tested.
- The desktop rollback (reinstall 0.2.0) was **not run**.

## 2. Release candidate

| Item | Value |
|---|---|
| Version | 0.3.0 (Phases 3 to 5), not published |
| Installer | `apps/desktop/src-tauri/target/release/bundle/nsis/PrintMonk Desk_0.3.0_x64-setup.exe` |
| Built | 12 December 2026, 07:15 (local), 17,929,753 bytes, with the release CSP (no localhost endpoints) |
| SHA-256 | `C050BB0E6F86A1EA8AB0E0481279AF44FCFD07A07056379F9527327EE6786F43` |
| Signature | NotSigned |
| Bundled SumatraPDF | 3.6.1 |

## 3. Conditions for the pilot (CONDITIONAL GO)

1. **Approved deploy of Phases 4 and 5.** Push (this deploys the database, functions and portal: RELEASE.md §0), then:
   - re-run the cron SQL with the 60 s timeout;
   - set `OPS_HEALTH_SECRET` and `ALERT_WEBHOOK_URL`, and add the uptime monitor;
   - run a production smoke test.
2. **Hardware pass on the 0.3.0 RC.** At minimum H1, H2, H4, H6, H7, H8 and H10 on this PC's HP Smart Tank (Windows 10), plus page ranges and the two-sided test. Then at least one pilot-shop PC, ideally Windows 11. Record the results; do not assume them.
3. **Legal contact details.** Grievance officer name, e-mail, phone and a postal address in `apps/web/src/site.ts`. A working support mailbox.
4. **Custom SMTP in Supabase Auth**, tested by a sign-up confirmation and a password reset to a non-team address.
5. **Full GPLv3 and AGPLv3 texts** added next to `LICENSE-SumatraPDF.txt`, with the SHA-256 in the release notes.
6. **The first encrypted backup taken**, plus a restore drill into a scratch project.

Billing stays off for the pilot: every pilot shop is on Free. For heavier users, Pro can be granted by an admin with a recorded reason, if you decide to.

## 4. Blockers for paid public launch (NO-GO today)

| Blocker | What closes it |
|---|---|
| Razorpay never exercised | Test-mode run of the PILOT-PLAN §7 checklist, then one real ₹1 or minimum-amount live test with refund, only on your approval. |
| Unsigned installer | Code-signing certificate (RELEASE.md §3). |
| No auto-update | Updater key pair and plugin (RELEASE.md §4). |
| No backups on the Free plan | Supabase Pro with daily backups (PITR optional), or the scheduled encrypted dumps proven by a restore drill. |
| Incomplete legal entity details | Registered business name, address and GST (if applicable) on the Terms, Refunds and invoices. |
| Pilot evidence | Pilot exit criteria met (PILOT-PLAN §6). |

## 5. What the phases delivered, compared with the original QR Print

| Original capability | Today (code) | In production |
|---|---|---|
| QR shop link `/s/:shopId` | Unchanged, test-protected | Working (verified) |
| Customer upload (PDF and photos) | Stronger validation, page ranges, estimate | v0.2.0 behaviour |
| Job status `/j/:id#token` | Plus payment state, frozen estimate | v0.2.0 behaviour |
| Desktop queue and silent printing | Honest outcomes, no auto-duplicates, crash recovery, diagnostics, preview | v0.2.0 installed |
| Reject and requeue | Kept, with confirmations | v0.2.0 |
| Cleanup | Retried, verified, logged, alerting | v0.2.0 cleanup (with timeouts) |
| Free and Pro plans, UPI to the shop | Unchanged entitlements; payment confirmation and reports added | Free and Pro (billing off) |

## 6. Pre-pilot validation (12 December 2026)

Authorised scope: local printer tests on the HP Smart Tank with minimal paper, and read-only production diagnostics. Nothing was pushed, deployed, published or switched on. No customer document was printed.

### 6a. Test results

| # | Test | How it was run | Result |
|---|---|---|---|
| T1 | All automated checks | vitest, tsc (web and desktop), cargo test, clippy `-D warnings`, deno check, builds | **PASS**: 280/280 TypeScript tests, 37/37 Rust tests (+1 opt-in hardware test), clippy clean, 6 functions type-check |
| T2 | Installer: clean upgrade from the old "QR Print Desk 0.2.0" to "PrintMonk Desk 0.3.0" | Silent installs (`/S`) run from a normal terminal on this PC | **PASS**: 0.2.0 removed, 0.3.0 registered, old folder deleted, `qrprint-desk.exe` v0.3.0, SumatraPDF 3.6.1 and its licence bundled, Start-menu shortcut, app-data folder kept |
| T3 | Installed app starts and signs in | Launched the installed exe; the owner signed in themself | **PASS** |
| T4 | Sign-in survives a real 0.2.0 → 0.3.0 upgrade | Not possible here: this PC only had dev-build sessions (a different storage origin) | **NOT VERIFIED** (no session to keep). Repeat on a shop PC running 0.2.0. |
| T5 | Printer discovery | Installed app, Printers panel | **PASS**: lists the HP (WSD), the new TCP/IP test queue after "Refresh list", and the virtual printers |
| T6 | Diagnostics match Windows | Compared with `Win32_Printer` and `Win32_PrintJob` | **PASS**: showed "offline, queue: printer error, 1 job waiting" exactly while Windows reported that, then "offline" only after the queue was cleared, then "Ready" on the working queue |
| T7 | Refuses an offline printer, no paper used | Installed app → Print test page on the offline WSD queue; repeated with the Rust harness | **PASS**: "Printer is not ready: offline. Nothing was sent." The spooler observer saw no job. Classified as *definite* (safe to retry). |
| T8 | Refuses a missing printer, no paper used | Rust harness, `printer_not_found` | **PASS**: definite failure in 0.6 s, nothing sent |
| T9 | Standard test page, colour | Installed app → Print test page (sheet 1) | **PASS**: the owner confirmed one complete sheet (border, swatches, grey ramp, text) |
| T10 | Copies + orientation + B&W + page range | Rust harness through the production print path with the installed SumatraPDF: synthetic 3-page PDF, `pages=2`, 2 copies, landscape, monochrome, A4 (sheets 2–3) | **PASS**: the spooler recorded 1 page (the range works). The owner confirmed exactly 2 sheets, both "PAGE 2 OF 3", landscape, red block printed grey. |
| T11 | Status accuracy (spooler stage) | Independent observer polling `Win32_PrintJob` every 0.4 s, compared with the app's reported stage | **PASS** for both paper jobs. Test page: spooling 09:52:01.6 → printing 09:52:02.9 → left the queue 09:52:52.8; the app said "finished sending". Job 2: 09:54:01.7 → left the queue 09:54:29.2; the app said `spoolerCompleted` at 29.5 s. |
| T12 | Two-sided (duplex) | Not run. The driver lists a duplex capability, but this model is believed to be manual-duplex only (unverified). | **NOT RUN** |
| T13 | Paper out / jam / printer switched off during a job | Not provoked (no safe way without hardware handling) | **NOT RUN** |
| T14 | Windows 11 | No machine | **NOT RUN** |
| T15 | Temp-file cleanup after printing | `%TEMP%\qrprint-desk` after the tests | **PASS**: 0 files left |

**Paper used: 3 A4 sheets** (1 test page + 2 copies). Ink: one colour test page and two mostly-text B&W pages.

### 6b. Real-world findings from this PC

1. **WSD printer ports go "Offline" while the printer is fine.**
   - Windows showed the HP as Offline (`DetectedErrorState = 9`), yet it answered on the network (192.168.0.110, ports 80, 443 and 9100 open).
   - A second queue on a **Standard TCP/IP port (9100)** with the same HP driver printed immediately.
   - This is the most likely failure at pilot shops.
   - **Resolution:** onboarding step "use a TCP/IP port" (PILOT-PLAN §2 step 5a). PrintMonk already refuses to print to an offline queue and says so.
2. **A job marked "printed" never printed.**
   - Production job `bd9357ed` (11 Dec 17:05, auto-print on, dev build) was sent to the offline WSD queue.
   - The app was then restarted mid-print (a dev-build rebuild). Crash recovery correctly marked it *interrupted* and moved it to Needs attention.
   - At 17:42 someone pressed **"It printed: confirm"**, but the job was still stuck in the Windows queue in Error. It never came out.
   - With the owner's approval it was cancelled from the queue on 12 Dec. Its file was already deleted from the server.
   - The protection worked: no automatic reprint. But **the confirm button trusts the operator**.
   - **Resolution (pilot blocker B5):** on Needs attention cards, show the printer's Windows queue state (jobs waiting or in error) next to "It printed: confirm", and warn before confirming while the queue holds errors.
3. **Saving a UPI ID has never worked in production.**
   - The `shops_upi_vpa_check` constraint uses the regex quantifier `{1,256}`. PostgreSQL's limit is 255, so every non-empty save fails with "invalid regular expression: invalid repetition count(s)".
   - It was reported from the installed app and reproduced in PGlite and in `tests/db-upgrade.test.ts`.
   - **Fixed in code:** migration `20261215000000_fix_upi_vpa_check.sql` (with rollback). Not deployed.
4. **Saving prices failed** in the 0.3.0 app ("Could not find the 'price_bw_duplex_paise' column").
   - The new app talks to the not-yet-migrated production database.
   - **Fixed:** the price editor only shows and saves the new price fields once the server has them, and says they come with the next server update.
   - Database errors now show as plain sentences.
   - "PrintMonktakes" now reads "PrintMonk takes".
   - Tests added. The rebuilt installer contains the fix.
5. **Correction to §1h and RELEASE.md §0.**
   - The repository has **no `SUPABASE_ACCESS_TOKEN` secret** (checked with `gh secret list`; only the `SUPABASE_PROJECT_REF` variable exists). So the old push-triggered workflow would have *skipped itself*: **pushing did not migrate the database**.
   - That workflow also deployed only 3 of the 6 functions.
   - Vercel does publish the portal on push.
   - The workflow is now **manual-only** (§7).

### 6c. Production cleanup timeouts: root-cause findings (read-only)

**Evidence:**
- `net._http_response`, the last 6 hours (36 calls): 8 timeouts.
  - **All 8 at :00 or :30** (04:00, 05:30, 06:00, 06:30, 07:30, 08:00, 08:30, 09:30).
  - **None** at :10, :20, :40 or :50.
  - That is 8 of the 12 half-hour marks in the window.
- Each timeout: DNS about 10 ms, TLS about 20 ms, then **about 4,967 ms waiting for a response**, cut off at pg_net's 5,000 ms default.
- Every successful call returned `{"cleaned":0}`: there was no work to do.
- `cron.job_run_details` reports every run as *succeeded* in 0.02 s, because pg_net only queues the request. Cron status says nothing about the HTTP result.
- Harmless timing probes (GET, no secret, so the function answers 405 without touching the database):
  - 0.87 s for the first call (start-up);
  - 0.28–0.36 s for later calls, **including across 10:00:00**;
  - the 10:00 cron call itself also succeeded.
- `supabase db push --dry-run` against production lists exactly the 2 pending migrations (now 3, with the UPI fix).

**Conclusion (probable, not proven):**
- The delay is **outside our function code**. The function itself answers in about 0.3 s, and the slow calls did no work.
- The delay is tied to **wall-clock half-hour marks**. That matches congestion in the shared Supabase Edge runtime or its gateway, when very many projects' cron jobs fire at :00 and :30.
- Whether the timed-out runs still finished on the server cannot be seen today: there is no run log until the Phase 4 `cleanup_runs` table is deployed.

**Impact so far:** none observed. Retention was always met: 0 stored files, because the next run 10 minutes later deletes anything due.

**Resolution:**
1. Deploy Phase 4: `cleanup_runs` gives proof of every run, and `ops_health` checks the last successful run.
2. Re-schedule the cron with **`timeout_milliseconds := 60000`** at **minutes 3, 13, 23 … 53**. Both changes are in `supabase/cron.sql.example` and `cron.local.sql`, not yet applied.
3. Watch `net._http_response` for 24 h afterwards. If timeouts continue off the half-hour marks, raise it with Supabase support with these timestamps.

## 7. Deployment strategy: pushes are separate from production

| Part | Before | Now (in code, takes effect when pushed) |
|---|---|---|
| Database migrations and Edge Functions | Workflow on every push touching `supabase/` (but skipped: no token) | `.github/workflows/deploy-supabase.yml` is **manual only** (`workflow_dispatch`): scope `plan-only` (dry run), `migrations-and-functions` or `functions-only`. It needs the confirm text `deploy production` and runs in the GitHub **environment `production`**, which the owner should give required reviewers. It deploys **all 6** functions (a test keeps that list complete). |
| Portal (Vercel) | Production deploy on every push to `master` | Unchanged in code. **Recommended:** in Vercel → Settings → Git, set the Production Branch to `production`, so pushes to `master` only make preview builds. The portal works with both the old and new database, so either order is safe. |
| Desktop | Manual GitHub release | Unchanged: manual, after approval |

A push of the current local commits (with the new workflow) therefore **changes nothing in the database or functions**. It only rebuilds the portal on Vercel (production unless the branch setting is changed).

Backup and restore before deploying: `docs/operations/PRE-DEPLOY-CHECKLIST.md`.

## 8. Remaining pilot blockers and exact resolutions

| # | Blocker | Exact resolution | Owner |
|---|---|---|---|
| B1 | Production lacks the Phase 4, Phase 5 and UPI-fix migrations and the new functions | Follow PRE-DEPLOY-CHECKLIST A1–A9 (backup + restore drill), then B1–B4: `supabase db push --remote --yes` (3 migrations), deploy the 6 functions, set `OPS_HEALTH_SECRET` + `ALERT_WEBHOOK_URL`, re-run `cron.local.sql`. Then section C checks. | Owner approval, then us |
| B2 | Grievance officer, address and phone are not published | Fill `grievanceOfficer`, `address` and `phone` in `apps/web/src/site.ts` (legal name too, if registered), and confirm `support@amanxthink11.com` receives mail. Deploy the portal. | Owner provides details |
| B3 | Sign-up and password e-mails (SMTP) unverified | Supabase → Authentication → SMTP: add a provider (e.g. Resend, Brevo, Amazon SES) with a verified sending domain. Test sign-up confirmation and password reset to an outside address. | Owner (account and DNS) |
| B4 | GPL/AGPL full texts not in the installer | Add `GPL-3.0.txt` and `AGPL-3.0.txt` (official texts from gnu.org, needs a download approval) next to `LICENSE-SumatraPDF.txt`, list them in `tauri.windows.conf.json` resources, rebuild. | Us, with approval |
| B5 | "It printed: confirm" can be pressed while the job is stuck in the Windows queue (finding 6b-2) | Desktop change: Needs attention cards show the printer's queue state (from `printer_diagnostics`), and confirming while the queue has errors or waiting jobs asks "Windows still has N job(s) waiting or in error. Did the page really come out?" Plus a unit test. | Us |
| B6 | WSD offline ports at shops | Onboarding step 5a: if the printer shows Offline or Problem but works from other apps, add a Standard TCP/IP port (Settings → Printers → Add a printer → "The printer that I want isn't listed" → TCP/IP address) and choose that queue in PrintMonk. | Pilot onboarding |
| B7 | Hardware gaps: duplex, jam, paper out, power off mid-job, Windows 11, a sign-in surviving a real 0.2.0 upgrade | Run H1–H11 on the first 3 pilot PCs (at least one Windows 11 and one duplex printer) during friendly onboarding. Record each result; do not infer. | Us + pilot shops |
| B8 | First backup and restore drill not done | PRE-DEPLOY-CHECKLIST A4–A7 | Us, before B1 |
## 9. Production deployment record (12 December 2026, approved by the owner)

| Step | Time (IST) | Result |
|---|---|---|
| A2 dry run | 18:08 | 3 pending migrations listed (Phase 4, Phase 5, UPI fix) |
| A4–A6 backup | 18:09 | `supabase db dump` needs Docker (not installed). A **logical backup** was taken instead with the read-only database role: every row of the shops, jobs, billing events, auth users and identities, buckets and storage-object tables, plus the migration history and the live definitions of 11 functions, 24 constraints and 7 policies. Saved as `backup/20261212-predeploy.json.dpapi` (22 KB, encrypted with Windows DPAPI for this Windows user, git-ignored). |
| A7 restore drill | 18:09 | **PASS** (`scripts/restore-drill.mjs`, scratch in-memory Postgres). Row counts identical (1 shop, 7 jobs, 0 billing events, 2 users). Ids, statuses and plans identical. **Production functions and constraints match the repo migrations exactly.** The restored shop is served by `shop_public()`. |
| Dress rehearsal | 18:10 | **PASS**: the 3 migrations applied to the restored real data. All rows kept. Existing jobs became `unpaid`. `ops_health()` runs. A UPI ID can be saved. |
| B1 migrations | 18:10:44–18:10:51 | **Applied**: `20261213000000`, `20261214000000`, `20261215000000`. Verified: 6 versions recorded, data unchanged, UPI check `{1,255}`, new functions owned by `postgres`, only `job_claim_payment` executable by anonymous users. |
| B1 functions | 18:11 | **Deployed**: create-job, submit-job, cleanup, create-subscription, billing-webhook, ops-health. |
| Secrets | 18:12 | `OPS_HEALTH_SECRET` set (random; copy in git-ignored `backup/ops-health-secret.local.txt` for the uptime monitor). **`ALERT_WEBHOOK_URL` not set**: it needs the owner's Slack, Discord or Google Chat webhook. Razorpay secrets untouched: **payments stay off**. |
| B3 cron | 18:12 | `qrprint-cleanup` re-scheduled to `3-59/10 * * * *` with a 60 s pg_net timeout. Verified in `cron.job`. |
| C smoke test (customer, synthetic PDF) | 18:13 | **9/9 PASS**: shop card with the new price fields; create-job with page range "2"; signed upload; submit-job → pending, 3 pages; status page shows range 2, 1 selected, **estimate ₹5.00**, payment `unpaid`; wrong token sees nothing; "I have paid" → `unverified` (not paid); anonymous users still cannot read jobs. Job `d3576c18` "PrintMonk deploy check" was left in the shop queue to reject or print. |
| C cleanup | 18:13, 18:23 | **Runs logged** in `cleanup_runs` (0.31 s and 0.27 s, no errors). pg_net returned 200 both times. |
| C health | 18:23 | `ops-health` returns **200 `ok: true`, no failing checks**. 401 without the secret or with a wrong one. |
| C portal | 18:24 | The live portal (still the Phase 2 build on Vercel) loads `/s/aman-singh` against the upgraded database. |

**Still open after the deploy:**
- B1-rest: set `ALERT_WEBHOOK_URL` and add the uptime monitor pointed at `ops-health`.
- Watch pg_net for timeouts over the next 24 h.
- The new portal is not deployed: no push was made. The live portal works without it, but customers don't get page ranges or "I have paid" until it is deployed.
- B2–B7 as listed in §8. B8 (backup and restore drill) is **done**.

**Pilot readiness after the deploy: about 78%.**