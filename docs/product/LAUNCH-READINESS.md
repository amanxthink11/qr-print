# PrintMonk launch-readiness audit (Phase 6)

Audit date: 12 December 2026. Scope: Phases 0 to 5 compared with the original QR Print functionality.

Legend:
- **Verified**: checked in this audit, with the evidence named.
- **Partly**: some of it checked.
- **Not verified**: could not be checked; nothing is assumed.
- **Blocked**: needs something only the owner can provide.

No hardware result below is inferred. If a row says "not run", it was not run.

## Decision

| Scope | Decision |
|---|---|
| **Invite-only free pilot (10 to 20 shops)** | **CONDITIONAL GO**, once the 6 pilot conditions in §3 are met. |
| Public launch / paid Pro (Razorpay on) | **NO-GO** until the blockers in §4 are closed. |

**Overall completion toward a paid public launch: about 65%.** Code, automated tests and documentation are about 90% done. Hardware, payments, signing, deployment and legal details are about 30%.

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
