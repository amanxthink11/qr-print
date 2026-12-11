# Implementation plan: QR Print → PrintMonk

Based on [PHASE-0-AUDIT.md](PHASE-0-AUDIT.md) (commit `7869a48`, 11 Dec 2026). The finding IDs (H-1, M-3, R-4 and so on) refer to that document.

> **Status update (12 Dec 2026):** the PrintMonk rebrand was done first, as requested ([PHASE-1-REBRAND.md](PHASE-1-REBRAND.md)), ahead of the correctness and release-engineering phases below. It follows the compatibility rules in Phase 3: identifier, routes, keys, allow-list and legacy download name unchanged; an installer migration was added and tested. The phases below still apply in their own order. **The auto-updater (2.1) is now the most urgent item**, so existing shops receive the rename.

## Principles
1. **Keep every working feature.** Every phase ends with the [regression checklist](PHASE-0-AUDIT.md#8-feature-preservation-regression-checklist) passing.
2. **Only add to the schema.** No columns are renamed or dropped while any released desktop version still reads them. New columns get defaults.
3. **Old links work forever:** `qr-print-omega.vercel.app/s/*`, `/j/*`, `QR-Print-Desk-setup.exe`, and the Tauri identifier `org.qrprint.desk`.
4. **Fix and test before shipping.** Each fix lands with a test (Vitest, Deno, pgTAP, or a written manual step) and goes to production through a reviewed, reproducible deploy.
5. **The rebrand comes last.** Auto-update and the compatibility work ship first, so the name change reaches every shop without breaking any.

---

## Phase 1: Correctness and billing safety (before charging money)

| # | Work | Fixes | Files | Test |
|---|---|---|---|---|
| 1.1 | Process the webhook atomically: one `apply_billing_event` RPC that inserts the event and updates the shop in a single transaction; a duplicate only counts once processed | H-1 | `billing-webhook/index.ts`, migration A | Deno test: update fails, then the retry succeeds |
| 1.2 | `shop_subscriptions` table (one row per Razorpay subscription); the webhook matches on it; checkout reuses an existing `created` subscription | H-2 | `create-subscription`, `billing-webhook`, migration A | Two checkouts, first one paid → upgraded |
| 1.3 | Always set a finite expiry; ignore events older than the last one processed for that subscription | M-5 | migration A, webhook | Out-of-order event tests |
| 1.4 | Atomic `create_job` RPC: per-shop advisory lock, quota and open-job cap checked inside the lock | M-1 | `create-job`, migration B | Parallel requests never exceed the limit |
| 1.5 | Trusted client IP: confirm Supabase Edge header behaviour, take the platform-added hop | H-4 | `_shared/http.ts` | Forged header test |
| 1.6 | Stale-claim recovery: `claimed_at`, cleanup returns `printing` claims older than 10 minutes to `pending`, `print_attempts` capped at 3 | M-2 | migration C, `useJobQueue.ts`, `cleanup` | Kill the app mid-print → job back in the queue |
| 1.7 | Delete the file only after `printed` is confirmed; retry the status update | M-4 | `useJobQueue.ts` | Simulated network failure |
| 1.8 | Reprint window: keep the file for 15 minutes after printing (cleanup already waits 10 minutes → make it 15), with a **Reprint** button in "Done today" | M-3 (mitigation) | `JobCard.tsx`, migration C (allow owner `printed → printing` for reprint) | Reprint works within 15 minutes |
| 1.9 | Auth: custom SMTP, Site URL and redirect URLs, a `/auth/confirmed` page, server-side password policy, leaked-password protection | H-3, L-8 | Supabase dashboard, `apps/web` | Sign up a non-member email |
| 1.10 | RLS test suite (pgTAP, run with `supabase test db`) covering the anonymous and owner rules from the audit | gap in §5 | `supabase/tests/*.sql`, CI | In CI |
| 1.11 | Deno tests for every Edge Function (validation, quota, webhook signature, idempotency) | §1 gap | `supabase/functions/**/test.ts`, CI | In CI |
| 1.12 | Reproducible Supabase deploys: add the `SUPABASE_ACCESS_TOKEN` secret (scoped token), or a checklist with `db push --dry-run` and a function diff | M-8 | `deploy-supabase.yml` | Dry run in CI |
| 1.13 | Razorpay test mode end to end: plans, webhook, upgrade, renewal, cancellation | §4 subscriptions | — | Billing section of the checklist |
| 1.14 | Supabase Pro plan, backups confirmed, cron run history checked | M-9, §5 retention | dashboard | Restore drill |

## Phase 2: Release engineering and compliance (before the next installer)

| # | Work | Fixes |
|---|---|---|
| 2.1 | **Tauri updater** (`tauri-plugin-updater`): signing key kept in a GitHub secret, `latest.json` published with releases, update prompt in the app | H-6 |
| 2.2 | Windows release workflow in CI (`windows-latest`): fetch a pinned SumatraPDF with checksum verification, build, sign, attach **both** asset names | M-8, §7 |
| 2.3 | Bundle GPLv3 and AGPLv3 texts in `sumatra/`, link the exact source tag for 3.6.1, archive the source tarball, state "unmodified" | M-7 |
| 2.4 | Generate `THIRD_PARTY_NOTICES.txt` (`cargo about` + `license-checker`) and ship it; show it from an About dialog | M-6, L-2 |
| 2.5 | Code signing (Azure Trusted Signing or an OV certificate) | SmartScreen |
| 2.6 | Split the CSP so development addresses aren't in production builds | L-1 |
| 2.7 | Lazy-load pdf-lib, qrcode and the poster code in the desktop app | M-11 |
| 2.8 | `cargo audit` in CI | L-10 |
| 2.9 | Account-deletion runbook and admin script | M-10 |
| 2.10 | Reserved shop IDs and sign-up throttling | L-3 |

**Exit criteria:** a v0.3 installer built entirely in CI, signed, with the updater, notices and GPL texts; installed as an upgrade over 0.2.0 with the session and settings kept (checklist R-3/R-5).

## Phase 3: PrintMonk rebrand (compatible)

Order matters. Each step needs the previous one shipped.

1. **The v0.3 updater reaches shops** (Phase 2). Wait until most active shops report the updated version; the heartbeat could carry the app version (add a column).
2. **Allow-list and CORS:** add the new domain and repository URLs to `capabilities/default.json` (keeping the old ones), and set `PORTAL_ORIGIN` to both origins. Ship as v0.3.x.
3. **New domain:** point the PrintMonk domain at Vercel, add it to the Supabase Auth redirect URLs, and keep `qr-print-omega.vercel.app` as an alias serving the same app (no redirect yet).
4. **Visible rename only:**
   - UI text, `productName` → "PrintMonk", poster text, landing page, legal entity name (to match KYC), Razorpay plan names.
   - **Keep:** `identifier = org.qrprint.desk`, the localStorage keys (or read the old ones as a fallback), the `QRPRINT_SUMATRA` variable and the old temp folder sweep, and the old download asset name next to the new one.
5. **Upgrade test on a clean VM:** 0.2.0 installed and signed in → PrintMonk installer. Expect one app, still signed in, settings kept, old shortcuts replaced. If NSIS installs side by side, add the old uninstall entry to the installer hooks.
6. **Posters:** new desktop builds print the new domain. Old posters keep working through the alias. Optionally, 301-redirect `/s/*` and `/j/*` from the old domain to the new one, keeping the full path (and fragment).
7. **Optionally rename the GitHub repo last.** GitHub redirects the old URLs, but update docs, badges and the allow-list first.

**No database migration is needed for the rebrand** (the schema has no brand names).

## Phase 4: Growth features (from the roadmap)
- "Paid" marker on jobs, daily totals, CSV export.
- LAN mode (offline shops); end-to-end encryption; ID-card tool; page ranges and preview.
- Business plan: branches, staff accounts, reports, invoices.
- Published macOS and Linux installers (CUPS printing already exists).
- Error monitoring (Sentry) with personal data scrubbed.

---

## Proposed migrations

All add to the schema only and are safe for the released 0.1 and 0.2 desktop apps, which read `print_jobs`, `shops` and `my_shop_billing()` and write only `status` and `reject_reason`.

### Migration A: billing integrity (Phase 1.1 to 1.3)
```sql
create table public.shop_subscriptions (
  subscription_id text primary key,               -- Razorpay sub_...
  shop_id         text not null references public.shops (id) on delete cascade,
  interval        text not null check (interval in ('monthly','yearly')),
  status          text not null default 'created',
  current_end     timestamptz,
  last_event_at   timestamptz,
  created_at      timestamptz not null default now()
);
alter table public.shop_subscriptions enable row level security;
revoke all on public.shop_subscriptions from anon, authenticated;
grant select, insert, update on public.shop_subscriptions to service_role;

alter table public.billing_events
  add column processed_at timestamptz,
  add column error text;

-- Backfill from shops.razorpay_subscription_id. Keep that column (read by nothing
-- in the clients) until a later cleanup migration.

-- apply_billing_event(event_id, event, subscription_id, current_end, created_at, payload)
--   security definer, service_role only. In ONE transaction:
--   insert the event (on conflict: return if processed_at is not null),
--   lock the subscription row, ignore if created_at <= last_event_at,
--   update shop_subscriptions and shops.plan / plan_expires_at (always finite),
--   set processed_at.
```

### Migration B: atomic job creation (Phase 1.4)
```sql
-- create_job(p_shop_id, p_job jsonb, p_ip_hash, p_limits jsonb) returns uuid
--   security definer, service_role only:
--   perform pg_advisory_xact_lock(hashtext(p_shop_id));
--   check accepting_jobs, monthly quota (shop_jobs_this_month), open-job cap, IP window;
--   insert into print_jobs ... returning id;
--   raise a specific SQLSTATE per limit so the function can map it to 402 or 429.
```

### Migration C: claims, retries, reprint (Phase 1.6 to 1.8)
```sql
alter table public.print_jobs
  add column claimed_at     timestamptz,
  add column print_attempts integer not null default 0,
  add column printed_at     timestamptz;

-- enforce_job_transition(): set claimed_at and increment print_attempts on
-- pending→printing; set printed_at on printing→printed; allow printed→printing
-- (reprint) within 15 minutes of printed_at while file_deleted_at is null.

-- jobs_needing_cleanup(): printed and rejected after 15 minutes (was 10).
-- New: release_stale_claims(): printing with claimed_at < now() - interval
-- '10 minutes' → pending (or → rejected with reason 'Printer did not respond'
-- once print_attempts >= 3). Called by cleanup.
```

### Migration D: version telemetry for the rollout (Phase 3.1)
```sql
alter table public.shops add column app_version text;
-- shop_heartbeat(p_version text default null) records the version.
-- The old zero-argument signature keeps working for 0.1/0.2 clients.
```

---

## Prioritized fix list

| Priority | IDs | Why |
|---|---|---|
| **P0: before any paid customer** | H-1, H-2, M-5, H-3, M-9, 1.13 | Money and onboarding correctness |
| **P1: before scaling up** | H-4, M-1, M-2, M-4, M-3, M-8, 1.10, 1.11 | Abuse resistance, reliability, regression safety |
| **P1: before the next installer** | M-6, M-7, H-6, 2.2 | Licence compliance, ability to ship fixes |
| **P2: before the rebrand** | Every R-# rule, Migration D | Keep existing shops and posters working |
| **P3: hygiene** | L-1 to L-10, M-10, M-11 | Hardening and polish |

## Definition of done for each phase
- Every new behaviour has a test; CI is green (Vitest, Deno, pgTAP, cargo test, clippy, audits).
- The regression checklist (audit §8) is executed and recorded in the pull request.
- Production migrations and functions match the release commit (dry-run diff attached).
- Docs updated: `docs/02-product-guide.md`, `03-architecture-and-security.md`, and this plan's status.
