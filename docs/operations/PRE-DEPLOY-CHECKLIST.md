# Pre-deployment checklist: backup, deploy, verify, restore

For deploying the pending migrations (`20261213000000_phase4_billing_cleanup_ops`, `20261214000000_phase5_business`, `20261215000000_fix_upi_vpa_check`) and the matching Edge Functions to the production project `qr-print`. Each step that changes production needs the owner's explicit go-ahead. Times are approximate.

## A. Before (no changes to production)

| # | Step | Command / where | Pass when |
|---|---|---|---|
| A1 | All checks green on the exact commit | `npx vitest run`, `npx tsc -p apps/web`, `npx tsc -p apps/desktop`, `cargo test`, `cargo clippy --all-targets -- -D warnings`, `deno check` (6 functions) | All pass |
| A2 | Know what will be applied | `npx supabase@latest db push --remote --dry-run` | Lists exactly the 3 migrations above (the first two were verified by dry run on 12 Dec 2026; the UPI fix was added afterwards) |
| A3 | Quiet time | Pick a time with no shop online: `select id, last_seen_at from shops` | No heartbeat in the last 10 min, or the shop was told |
| A4 | **Schema backup** | `npx supabase@latest db dump --linked -f backup\YYYYMMDD-schema.sql` | File is non-empty and contains `create table "public"."shops"` |
| A5 | **Data backup** (shops, billing, accounts; job rows are short-lived but included for rollback) | `npx supabase@latest db dump --linked --data-only --schema public -f backup\YYYYMMDD-public.sql` and `npx supabase@latest db dump --linked --data-only --schema auth -f backup\YYYYMMDD-auth.sql` | Both files are non-empty |
| A6 | Encrypt and store | e.g. `7z a -p -mhe=on backup\YYYYMMDD.7z backup\*.sql`, then delete the plain `.sql` files. Store off this PC. | The archive opens with the password. Plain files are deleted. |
| A7 | **Restore drill** (scratch project or local Postgres, never production) | Create a free scratch project → `psql <scratch-url> -f schema.sql` → `-f auth.sql` → `-f public.sql`, then count rows | Row counts match production: `select count(*) from shops`, `print_jobs`, `billing_events`, `auth.users` |
| A8 | Rollback scripts at hand | `supabase/rollback/20261214000000_down.sql`, then `…20261213000000_down.sql` | Both open. Their order is understood (Phase 5 first). |
| A9 | Note the current function versions | Supabase → Edge Functions (note "updated at" for each) | Written down |

`backup/` is git-ignored. Dumps contain e-mail addresses, password hashes and customer names: never send them anywhere unencrypted.

## B. Deploy (production changes, needs approval)

1. **Migrations and functions.** Either:
   - Run *Actions → Deploy Supabase (manual)* with scope `migrations-and-functions` and confirm text `deploy production`. This needs the `production` environment and its secret.
   - Or locally: `npx supabase@latest db push --remote --yes`, then `npx supabase@latest functions deploy <fn> --remote --yes --no-verify-jwt` for create-job, submit-job, cleanup, create-subscription, billing-webhook and ops-health.
2. **Secrets for the new functions:** `npx supabase@latest secrets set OPS_HEALTH_SECRET=<random> ALERT_WEBHOOK_URL=<incoming webhook>`.
3. **Cron:** run the updated `supabase/cron.local.sql` in the SQL editor. It re-schedules `qrprint-cleanup` with `timeout_milliseconds := 60000`, at minutes `3,13,23,33,43,53`, off the busy :00 and :30 marks (see LAUNCH-READINESS §6).
4. **Portal:** happens on push (Vercel). It works with both the old and the new schema, so ordering doesn't matter.

## C. Verify (within 30 minutes)

| Check | How | Pass when |
|---|---|---|
| Migrations recorded | `select version from supabase_migrations.schema_migrations order by 1` | Ends with `20261213000000`, `20261214000000`, `20261215000000` |
| Existing data intact | Row counts as in A7 | Unchanged |
| QR link | Open `/s/<shop>` on a phone | Shop card loads |
| Upload → print → confirm → status | One synthetic document from the owner's phone | The status page shows "Sent to the printer", then the payment state |
| Cleanup runs | `select * from cleanup_runs order by id desc limit 3` after 20 minutes | A finished row with no error |
| Health | `select public.ops_health()` and the uptime monitor | All counters 0, last cleanup within 40 min |
| pg_net | `select coalesce(status_code::text,'timeout'), count(*) from net._http_response where created > now() - interval '1 hour' group by 1` | No timeouts |

## D. Restore / rollback (if C fails)

1. Stop the bleeding: in the desktop app, switch Accepting uploads off.
2. Functions: redeploy the Phase 3 versions (`git checkout e865f6f~4 -- supabase/functions`, then deploy).
3. Database schema: run `supabase/rollback/20261215000000_down.sql` (only if needed), `supabase/rollback/20261214000000_down.sql`, then `supabase/rollback/20261213000000_down.sql`, in the SQL editor, then delete their rows from `supabase_migrations.schema_migrations`. Both scripts keep shops, plans, jobs and billing events (tested).
4. Data loss or corruption: restore from the A5 dump into the affected tables. Rehearse this in the scratch project first.
5. Re-run section C. Record the incident (RUNBOOK §5).

## E. Without Docker (what was used on 12 December 2026)

`supabase db dump` runs `pg_dump` in Docker. Without Docker, take the logical backup with the read-only role and rehearse the restore in memory:

1. Export: each table as JSON through `npx supabase@latest db query --remote --read-only "select coalesce(json_agg(t), '[]') from (<table>) t"`. Include the live function, constraint and policy definitions. Combine into one JSON file and encrypt it at once (DPAPI or 7-Zip AES).
2. Restore drill: decrypt into memory and pipe into `node scripts/restore-drill.mjs <production migration version> --rehearse`. This checks row counts, ids and statuses, function and constraint parity with the repo, and then applies the pending migrations to the copy.
3. Real restore (only if ever needed): create a scratch project with the migrations, then insert the rows with `json_populate_recordset`, the same way the drill does. Rehearse it first.