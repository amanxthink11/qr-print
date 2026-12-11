# Phase 4: security, billing and operational hardening

Status: implemented and tested locally. **Nothing is deployed.** The migration, the Edge Functions, the secrets and the cron change each need approval before they go to production. No charges were made and no production records were changed. The production checks in §1 were read-only queries.

## 1. What was inspected

| Area | How | Result |
|---|---|---|
| Live database grants and RLS | Read-only queries (`--read-only`) against production | anon: no access to any table. RLS on for every public table. authenticated: select only, with writes limited to columns. |
| Anonymous RPCs | `has_function_privilege('anon', …)` | Only `shop_public`, `job_status_public` and three harmless pure helpers (`plan_monthly_limit`, `effective_plan`, `current_month_start`) |
| Storage | `storage.buckets`, `pg_policies` | `jobs` bucket private, PDF only, 25 MB. Policies let owners read and delete only their own shop folder. No insert or update policy, so uploads go only through signed URLs. |
| Cleanup cron | `cron.job`, `cron.job_run_details`, `net._http_response` | **6 of 26 calls timed out (pg_net 5 s limit), yet cron logged all 26 as "succeeded".** No overdue files today. |
| Secrets | `supabase secrets list` (names and hashes only) | `IP_HASH_SALT`, `PORTAL_ORIGIN` and `CLEANUP_SECRET` are set. Razorpay secrets are not set (billing is off). |
| Billing data | Row count | `billing_events`: 0 rows. No production subscription records exist. |
| Code | Every migration, Edge Function, desktop capability and CSP, temp-file code, and portal payment UI | Findings below |

## 2. Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| F1 | **High** | **Webhook skips failed updates.** It inserted the event (idempotency record) *before* updating the plan. If the update failed, it returned 500, Razorpay retried, the insert hit the unique key, and the code answered "duplicate" with 200. **The plan update was skipped forever.** | Fixed: `apply_billing_event()` records and applies in one transaction. A failure rolls back both, so the retry applies it. Failures are logged separately (`record_billing_failure`) and raise an alert. |
| F2 | **High** | **Out-of-order deliveries.** An older event arriving late could overwrite newer state: a late `charged` after `cancelled` re-extended Pro, and a renewal with an earlier period end shortened paid time. Concurrent duplicates could race. | Fixed: a per-shop `billing_event_at` ordering key (events older than the last applied are recorded as `stale`), an advisory lock per event id, and paid-through time never shrinks on renewal. |
| F3 | Medium | **Cleanup is not observable or retryable.** pg_net's 5 s timeout made cron report success while calls timed out. One storage error aborted the whole run, and one bad file blocked every later batch. There was no run log. Metadata purge ran only when files were due. | Fixed in code: per-file isolation and retry with backoff, a `cleanup_runs` log, an orphan scan (objects with no job, objects whose delete silently failed, objects past 25 h), purge on every run, and `ops_health()` with alerts. **Cron timeout 60 s:** in `cron.sql.example`, it needs a production change. |
| F4 | Medium | **Webhook stored the full payload.** The full Razorpay payload, which can include e-mail, phone, VPA or card details, went into `billing_events`. | Fixed: only ids, statuses, amounts and dates are stored. There are 0 existing rows, so nothing needs redacting. |
| F5 | Medium | **Rate limit used only the IP.** The limit relied only on the first `X-Forwarded-For` hop, which carrier NAT shares and some proxies let the client influence. | Fixed: a per-shop burst limit (`SHOP_JOBS_PER_10_MIN`, default 60 per 10 min), IP validation, and an HMAC-keyed IP hash that falls back to the service key, never unkeyed. Residual: see R1. |
| F6 | Medium | **Weak PDF validation.** It accepted HTML or script before `%PDF-` (polyglots), truncated uploads (no `%%EOF`), `/Launch` actions, and pages with absurd sizes. | Fixed: `_shared/pdfCheck.ts` rejects these. JavaScript, attachments and encryption are flagged in logs but still allowed. Rejected files are deleted at once. |
| F7 | Low | **Token comparison.** `submit-job` compared token hashes with `!==`. | Fixed: constant-time comparison. Same 404 for "no job" and "wrong token". Concurrent double submit handled. |
| F8 | Low | **Desktop temp files.** Names were predictable (pid + time) and written with a plain create, so a pre-planted file or link could be reused. The sweep could act on directories named `job-*.pdf`. | Fixed: `create_new` (O_EXCL), a random name component, a partial file removed on error, and the sweep acts only on plain files. Per-user `%TEMP%`, deleted on drop, on failure and on start (Phase 3). |
| F9 | Low | **Retention wording.** The privacy page said "at most 24 hours", but the real worst case is 24 h plus the cleanup interval plus retries. It did not mention billing records, logs or backups. | Fixed: precise wording that describes only what is live today. Add "failed deletions are retried and we are alerted" **after** deploy. |
| F10 | Low | **UPI wording.** "Paid directly to …" read like a payment confirmation. | Fixed (EN and HI): "Payment goes directly to … PrintMonk does not see or confirm UPI payments." There is no payment state in the database. A test enforces this. |
| F11 | Low | **Unstructured logs.** Plain `console.error`. One path logged the Razorpay error body. No request ids, no alerting. | Fixed: `_shared/log.ts` writes structured JSON with redaction by key (tokens, signatures, bodies, names, contact details, UPI, IP), a request id echoed in `x-request-id`, and `alert()` to `ALERT_WEBHOOK_URL` throttled to once per 10 min per key. |
| F12 | Low | **Updates moved `updated_at`.** The status trigger bumped `updated_at` on every update, so cleanup bookkeeping would postpone the 10-minute reprint window. | Fixed: `updated_at` moves only when status or content columns change. |

Verified as correct, with no change needed:
- tenant isolation (RLS on shops, jobs and storage);
- column grants (owners cannot set plan, ids or billing fields);
- status-transition trigger;
- private bucket;
- job tokens: 256-bit random, stored as SHA-256 only;
- signed one-time uploads;
- CORS restricted (`PORTAL_ORIGIN` set);
- no service-role or Razorpay secret in any client (enforced by a test);
- the desktop `opener` allow-list is limited to 4 https origins.

### Residual risks (accepted or for later)

| # | Risk | Mitigation / next step |
|---|---|---|
| R1 | Supabase's first `X-Forwarded-For` hop may be client-influenced. | Per-shop limit added. Confirm the gateway behaviour with Supabase, and add a CAPTCHA (e.g. Cloudflare Turnstile) if abuse appears. |
| R2 | Monthly quota check is not atomic: concurrent uploads can exceed the limit by a few. | Acceptable. Make it atomic with an `insert … where (select count) < limit` RPC if needed. |
| R3 | Free plan: the project pauses after inactivity, which stops cleanup, and there are no downloadable backups. | `ops-health` and an external monitor detect a stopped cleanup. Move to Pro before selling. Weekly encrypted dumps until then (RUNBOOK §2). |
| R4 | `CLEANUP_SECRET` is visible in `cron.job` to database admins and in the git-ignored `cron.local.sql`. | Move it to Supabase Vault (`vault.decrypted_secrets`) in the cron command. |
| R5 | Encrypted PDFs (user password) pass validation but may not print silently. | Hardware test. Consider rejecting PDFs that require a password with a helpful message. |
| R6 | The desktop CSP allows `localhost:54321` (local dev) in release builds. | Strip it in the release config. Low risk, because the app talks only to Supabase. |
| R7 | Billing has not been run end to end with Razorpay **test mode**. | Before launch, use test keys and a test webhook: activate, charge, cancel, then replay events out of order from the dashboard. |

## 3. Migration

**`supabase/migrations/20261213000000_phase4_billing_cleanup_ops.sql`.** It is additive: no column is dropped or renamed, and plan limits are unchanged (Free 100, Pro 10 000).

- `billing_events`: adds processed_at, outcome, error, attempts, subscription_id and event_created_at. Old rows are marked `legacy` and processed.
- `shops.billing_event_at`: written only by the service role. Owners cannot write it (tested).
- `print_jobs`: adds cleanup_attempts, cleanup_attempted_at and cleanup_error.
- New table `cleanup_runs`, service role only.
- New functions, all `security definer`, `search_path = ''`, service role only:
  - `apply_billing_event`
  - `record_billing_failure`
  - `record_cleanup_failure`
  - `purge_expired_metadata`
  - `orphan_job_objects`
  - `ops_health`
- Replaced with the same signatures: `jobs_needing_cleanup` (adds backoff), `mark_jobs_cleaned` (idempotent), and `enforce_job_transition` (same rules; only the `updated_at` handling changed).

**Compatibility.**
- The current production functions keep working on the new schema. The old cleanup calls the same two RPCs. The old webhook's inserts still work, but they would appear as "unprocessed" in `ops_health`. Razorpay is off, so there are none.
- Deploy order: migration first, then functions.

### Rollback

`supabase/rollback/20261213000000_down.sql`:
1. Redeploy the Phase 3 versions of the `billing-webhook` and `cleanup` functions.
2. Run the script. It restores the original functions and drops the new columns, table and functions. Shops, plans, jobs and billing events are kept.
3. Delete the row in `supabase_migrations.schema_migrations`.

`tests/db-smoke.test.ts` runs the rollback for real and re-applies the migration.

### Production deploy steps (each needs approval)

```powershell
npx supabase@latest db push
npx supabase@latest functions deploy billing-webhook cleanup ops-health create-job submit-job create-subscription
npx supabase@latest secrets set OPS_HEALTH_SECRET=<random> ALERT_WEBHOOK_URL=<incoming webhook>
```

Then run `supabase/cron.local.sql` again (adds `timeout_milliseconds := 60000`), add the external uptime monitor (RUNBOOK §4), and check `select public.ops_health();`.

## 4. Tests

| Suite | Tests | What it proves |
|---|---|---|
| `tests/db-authz.test.ts` | 27 | Real migrations, RLS and grants in PGlite. Anon cannot read any table or call privileged functions, and sees a job only with its exact token. Owner A cannot read, change or delete shop B's jobs or files, cannot grant itself Pro or change billing or id fields, and is limited to legal transitions. |
| `tests/db-billing.test.ts` | 12 | Activation and grace period. Duplicate is a no-op. **Regression for F1:** an injected failure leaves nothing processed, the failure shows in `ops_health`, and the retry applies with attempts = 2. Legacy unprocessed rows. **Out of order** (F2). Cancellation honours paid time. Renewals never shorten. Unknown subscriptions are rejected. Free entitlements unchanged. |
| `tests/db-cleanup.test.ts` | 7 | Retention selection (10-minute reprint window, 1 h abandoned, 24 h). Backoff and retry after failure. Idempotent marking. Orphan detection. Overdue reporting. 30-day and 90-day purge. Health. |
| `tests/db-smoke.test.ts` | 2 | Every migration applies on an empty database. The rollback keeps data and can be re-applied. |
| `tests/security-units.test.ts` | 23 | HMAC verification. Webhook parsing and minimisation (no e-mail, phone, VPA or card stored). Log redaction and throttled alerts. No raw logging in functions. PDF checks. Keyed IP hash. UPI wording and no payment state. No secrets in client code. |
| Rust (`cargo test`) | 34 | Adds unique `create_new` temp files and a sweep that skips directories. |
| Earlier suites | 123 | Unchanged and passing |

Results:
- `vitest`: **194/194 passed** (13 files).
- `cargo test`: **34/34 passed**.
- `cargo clippy --all-targets`: clean.
- `tsc` for web and desktop: clean.
- `deno check` on all 6 Edge Functions: clean.

Integration tests use **PGlite** (in-memory Postgres 17, `@electric-sql/pglite`) with a small Supabase stub (`tests/db/supabaseStub.sql`: roles, `auth.uid()`, storage tables). No network and no real project are involved. They do not cover the Supabase Storage API itself or the Edge runtime: those need a staging project (R7).

## 5. Completion

| Item | Status |
|---|---|
| 1. Tenant isolation and anonymous access | Done (live verification + 27 tests) |
| 2. Signed URLs, tokens, rate limits | Done (R1, R2 documented) |
| 3. PDF validation and untrusted files | Done (R5) |
| 4. Observable, retryable cleanup consistent with retention claims | Done in code. Cron timeout and alerts need deploy. |
| 5. Desktop temp files and crash cleanup | Done |
| 6. Webhook cannot skip failed updates | Done (regression test) |
| 7. Duplicate and out-of-order webhooks | Done |
| 8. UPI links separate from verified payment | Done |
| 9. Structured logging, error hooks, alerts | Done in code. `ALERT_WEBHOOK_URL` and the monitor need setup. |
| 10. Integration tests for authorization and billing | Done (48 database tests) |
| 11. Backup, restore, incident response, retention docs | Done: [operations runbook](../operations/RUNBOOK.md) |
| Production deploy, Razorpay test-mode run, Vault for the cron secret | **Not done.** Needs approval or credentials. |

**Overall: about 80%.** The code, tests and docs are complete. The remaining 20% is the approved production rollout (migration, functions, secrets, cron timeout, monitor), an end-to-end Razorpay test-mode run, and moving the cron secret to Vault.
