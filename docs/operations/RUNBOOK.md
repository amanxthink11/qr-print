# PrintMonk operations runbook

Covers backup and restore, monitoring and alerts, incident response, data retention, and secret rotation for the hosted service: Supabase project `qr-print`, Vercel project `qr-print`.

Never paste secrets, documents, customer names or database dumps into tickets, chat or AI tools.

---

## 1. What matters and where it lives

| Data | Where | Can it be restored? |
|---|---|---|
| Shop accounts (`auth.users`, `public.shops`), plans, UPI details | Supabase Postgres | Yes, from a database backup or dump |
| Billing history (`public.billing_events`) | Supabase Postgres, and Razorpay (the source of truth) | Yes. It can also be rebuilt from the Razorpay dashboard. |
| Print jobs (`public.print_jobs`) | Supabase Postgres, metadata kept 30 days | Not needed. It is short-lived by design. |
| Documents | Supabase Storage, private `jobs` bucket, kept at most about 24 h | **No, on purpose.** They are never backed up. |
| Desktop app settings and print journal | Each shop PC (WebView localStorage) | No. It is recreated automatically. |
| Code, migrations, functions | GitHub `amanxthink11/qr-print` | Yes |

## 2. Backups

**Supabase plans.**
- Free plan: no downloadable backups.
- Pro plan: daily backups, 7 days.
- PITR: an add-on.

Until the project is on Pro, take your own logical backups.

**Weekly logical backup** of shops, billing and accounts. It excludes job data to keep the retention promise.

```powershell
npx supabase@latest db dump --linked -f backup\schema.sql
npx supabase@latest db dump --linked --data-only --schema public -x public.print_jobs -x public.cleanup_runs -f backup\public-data.sql
npx supabase@latest db dump --linked --data-only --schema auth -f backup\auth-data.sql
```

- `auth-data.sql` contains password hashes and e-mail addresses. **Encrypt it** (for example with `age` or 7-Zip AES-256) before it leaves the machine, store it in a private location, and keep at most 8 weekly copies.
- Never commit dumps. `backup/` belongs in `.gitignore`.
- Restore-test a dump into a scratch project once per quarter (see §3).

## 3. Restore

**A. Bad migration or bad data in the live project**
1. Stop writes if needed: in the desktop app, pause uploads ("Accepting uploads" off), or turn off the Edge Functions.
2. Pro plan: Dashboard → Database → Backups → restore (or PITR to just before the incident).
3. Free plan: re-apply the last good dump with `psql "$DB_URL" -f backup\public-data.sql` into fresh tables. Ask before you overwrite production.
4. For a schema rollback, use the matching script in `supabase/rollback/`. Each file explains its order and its data impact.

**B. Project lost: rebuild into a new project**
1. Create a project in the same region (Mumbai), then `npx supabase@latest link --project-ref <new>`.
2. `npx supabase@latest db push`: applies every migration, including the private `jobs` bucket.
3. Restore `auth-data.sql`, then `public-data.sql`, with `psql`.
4. Set the secrets (§7) and deploy all functions: `npx supabase@latest functions deploy`.
5. Re-create cron from `supabase/cron.sql.example`.
6. Update `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel and in the desktop build, then redeploy and publish a desktop update.
7. Update the Razorpay webhook URL. Replay missed webhooks from the Razorpay dashboard: duplicates are safe.

**C. Billing state wrong for a shop.** Compare with the Razorpay dashboard. Re-send the latest subscription webhook from Razorpay. `apply_billing_event` ignores duplicates and stale events, so replaying is safe. Do not edit `plan` or `plan_expires_at` by hand unless you have the user's approval and a ticket.

## 4. Monitoring and alerts

| Signal | Source | Alert |
|---|---|---|
| Documents past the 24 h deadline | `ops_health().overdue_files`, `stored_objects_past_retention` | `cleanup` sends `retention_at_risk` to `ALERT_WEBHOOK_URL`, and `ops-health` returns 503 |
| A file that keeps failing to delete | `cleanup_failing_files` (3 or more attempts) | Same |
| Cleanup not running (project paused, cron or pg_net broken) | `last_cleanup_finished_at` older than 40 min | `ops-health` returns 503 (external monitor) |
| Billing event failed to apply | `billing_events.error`, `billing_unprocessed` | `billing-webhook` sends `billing_apply_failed`, and `ops-health` returns 503 |
| Razorpay checkout creation failing | Function logs | `razorpay_create_failed` alert |
| Unhandled function errors | Function logs | `unhandled` alert |

**Setup** (needs approval, because it changes production):

```powershell
npx supabase@latest secrets set ALERT_WEBHOOK_URL=https://hooks.slack.com/services/... OPS_HEALTH_SECRET=<random 32+ chars>
npx supabase@latest functions deploy cleanup billing-webhook ops-health create-job submit-job create-subscription
```

Then point an uptime monitor (Better Stack, UptimeRobot, Healthchecks.io) at `https://<ref>.supabase.co/functions/v1/ops-health`:
- header `x-ops-secret: <OPS_HEALTH_SECRET>`;
- every 10 minutes;
- alert on any non-200 response.

**Logs:** Supabase → Edge Functions → Logs. Each line is JSON with `fn`, `request_id`, `event` and `level`. Search by `request_id`: the portal shows it in the `x-request-id` response header. Logs never contain document contents, tokens, customer names, UPI ids or IP addresses (`supabase/functions/_shared/log.ts`).

**Useful queries** (SQL editor, read-only):

```sql
select public.ops_health();
select * from public.cleanup_runs order by id desc limit 20;
select event_id, event, outcome, attempts, error, created_at from public.billing_events
 where processed_at is null or error is not null order by created_at desc;
select status_code, timed_out, count(*) from net._http_response group by 1, 2;
```

## 5. Incident response

**Severity levels**
- **SEV1:** a data exposure, such as a document or customer data visible to the wrong party, a leaked secret, or someone being given Pro without paying.
- **SEV2:** core flow down (uploads or printing for all shops), or documents kept past 24 h.
- **SEV3:** a degraded feature, or a single shop affected.

**Steps**
1. **Triage (15 min):** what, since when, how many shops or customers, and whether it is still happening. Open a private incident note with a timeline (UTC).
2. **Contain:**
   - Leaked secret: rotate it at once (§7).
   - Exposure through a function: deploy a fix, or turn the function off in the Supabase dashboard.
   - Storage exposure: confirm the `jobs` bucket is private (`select public from storage.buckets where id = 'jobs'` must be false) and remove any policy that was added by mistake.
   - Retention breach: run cleanup by hand, by POSTing with `x-cleanup-secret`, and check `ops_health()`.
3. **Preserve evidence:** export the relevant function logs and `cleanup_runs` and `billing_events` rows. **Do not** copy documents.
4. **Fix and verify:** add a regression test (see `tests/db-*.test.ts`), deploy, and confirm with `ops_health()` and the logs.
5. **Notify** (SEV1 involving personal data):
   - Inform affected shops without delay.
   - Under India's DPDP Act 2023, report personal-data breaches to the Data Protection Board and to affected people in the prescribed form and timeline.
   - CERT-In requires certain cyber incidents to be reported **within 6 hours** of noticing them.
   - Confirm the current rules with a lawyer: this runbook is not legal advice.
6. **Postmortem within 5 days:** cause, impact, timeline, what worked, and follow-up actions with owners. Blameless.

## 6. Data retention (what the system enforces)

| Data | Retention | Enforced by |
|---|---|---|
| Documents, printed or rejected | About 10 min after the final status (reprint window). The desktop's "Confirm printed" deletes at once. | `jobs_needing_cleanup` + `cleanup` every 10 min |
| Documents, abandoned uploads | 1 hour | Same |
| Documents, everything else | About 24 h after upload (`expires_at`) | Same, plus the orphan scan for objects older than 25 h |
| Failed deletions | Retried with backoff (10 min × attempts, max 2 h). Alert after 3 failures. | `record_cleanup_failure`, `ops_health` |
| Job metadata (customer name, file name, options) | 30 days after the file is deleted | `purge_expired_metadata` (every cleanup run) |
| Cleanup run log | 90 days | `purge_expired_metadata` |
| Billing events | Minimal fields only (ids, statuses, amounts), kept for accounting | Webhook stores `minimal` only |
| Desktop print journal | 3 days, per PC | `printFlow.ts` |
| Desktop temp PDFs | Deleted after each print, on failure, and on app start | `printing.rs` |
| Function logs | Provider retention (Supabase) | No personal data is logged |

Changing any of these means updating the privacy page (`apps/web/src/pages/Legal.tsx`) and `marketing/content.ts` in the same change.

## 7. Secrets

| Secret | Where | Rotate |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` / secret keys | Supabase only (functions get them automatically) | Dashboard → API keys. Never in the apps, never in git. |
| `CLEANUP_SECRET` | Function secret + cron job | `secrets set`, then re-run `cron.sql` (git-ignored `cron.local.sql`) |
| `OPS_HEALTH_SECRET` | Function secret + uptime monitor | `secrets set`, then update the monitor |
| `IP_HASH_SALT` | Function secret | Rotating it only resets the 10-minute rate-limit windows |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Function secrets | Razorpay dashboard, then `secrets set` |
| `ALERT_WEBHOOK_URL` | Function secret | Re-create the incoming webhook |

Only the publishable (anon) key ships in the web and desktop apps. `tests/security-units.test.ts` fails if a service-role or Razorpay secret name appears in client code.
