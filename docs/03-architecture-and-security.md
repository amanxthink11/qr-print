# Architecture and security

## System overview

```
┌──────────────────────┐        ┌───────────────────────────────────────────┐        ┌────────────────────────┐
│ Customer's phone     │        │ Supabase (Postgres, Storage, Auth,        │        │ Shop PC                │
│ Portal (React, Vite) │        │ Realtime, Edge Functions)                 │        │ PrintMonk Desk (Tauri 2)│
│ hosted on Vercel     │        │                                           │        │ React UI + Rust        │
│                      │ create │ create-job ─► print_jobs (uploading)      │        │                        │
│ 1. pick files, opts  ├───────►│           ─► signed upload URL            │        │                        │
│ 2. build one PDF     │ upload │                                           │        │                        │
│    on the phone      ├───────►│ storage: bucket "jobs" (private, PDF only)│        │                        │
│ 3. submit            ├───────►│ submit-job ─► checks %PDF, counts pages   │Realtime│ 4. queue updates       │
│                      │        │           ─► print_jobs (pending) ────────┼───────►│ 5. claim (→ printing)  │
│ 6. status by token   │◄───────┤ job_status_public(job, token)             │◄───────┤    download (signed)   │
│ 7. Pay with UPI ─────┼──┐     │                                           │        │    print via SumatraPDF│
└──────────────────────┘  │     │ cleanup (cron, every 10 min): deletes     │        │    or CUPS lp          │
                          │     │ printed, rejected, expired and abandoned  │        │ 6. → printed, delete   │
         UPI app ◄────────┘     │ files                                     │        │    file                │
   (money straight to the shop) │ create-subscription / billing-webhook ◄───┼─ Razorpay (Pro subscriptions)   │
                                └───────────────────────────────────────────┘        └────────────────────────┘
```

| Part | Tech | Code |
|---|---|---|
| Customer portal and website | React 19, Vite, TypeScript; Vercel | [`apps/web`](../apps/web) |
| Shop desktop app | Tauri 2 (Rust and WebView2), React | [`apps/desktop`](../apps/desktop) |
| Database, auth, files, realtime | Supabase (Postgres 17) | [`supabase/migrations`](../supabase/migrations) |
| Server logic | Supabase Edge Functions (Deno) | [`supabase/functions`](../supabase/functions) |
| Shared validation rules | Plain TypeScript, used by all three runtimes | [`supabase/functions/_shared/jobRules.ts`](../supabase/functions/_shared/jobRules.ts) |
| Silent printing | SumatraPDF (Windows), `lp` (CUPS) | [`apps/desktop/src-tauri/src/printing.rs`](../apps/desktop/src-tauri/src/printing.rs) |

## The life of a print job

1. **Prepare on the phone.** The portal reads the selected files. Photos are decoded with EXIF rotation applied, shrunk to at most 3,508 px, and re-encoded as JPEG. Everything is combined into **one PDF** with pdf-lib. A single PDF on its own is passed through untouched. pdf-lib is loaded only once files are picked, so the first page stays light.
2. **`create-job`** (Edge Function, service role):
   - validates the shop ID, name, file name, size (25 MB or less) and options;
   - checks the shop exists and is accepting jobs;
   - enforces the **monthly plan quota**, and rate limits of 15 jobs per IP per 10 minutes and 200 open jobs per shop;
   - creates the job with status `uploading`, a random **32-byte status token** (only its SHA-256 hash is stored), and a salted IP hash;
   - returns a one-time **signed upload URL** for `jobs/<shop>/<job>.pdf`.
3. **Upload.** The phone uploads straight to Storage with that URL. The bucket is private and accepts only PDFs up to 25 MB.
4. **`submit-job`** downloads the file on the server, checks the `%PDF-` header, opens it with pdf-lib, and counts pages (300 at most). Any failure **rejects the job and deletes the file**. If it passes, the job becomes `pending`.
5. **Queue.** PrintMonk Desk subscribes to Realtime changes on `print_jobs` for its shop, which row-level security filters, and refetches every minute as a safety net.
6. **Print.**
   - The desk **claims** the job (`pending → printing`, only if it's still pending), so two PCs can never both print it.
   - It downloads the file through a short-lived signed URL.
   - It passes the bytes to Rust as a raw IPC body. Rust checks the PDF header again, writes a private temp file (always deleted afterwards), and runs SumatraPDF with `-print-to <printer> -print-settings "<copies>x,<color|monochrome>,<duplex>,paper=<size>,<orientation>,fit" -silent -exit-when-done`.
   - Success: the job becomes `printed` and the file is deleted. Failure: the job goes back to `pending` and the error is shown on its card.
7. **Status.** The customer's page polls `job_status_public(job_id, token)` every 4 seconds until the job finishes.
8. **Cleanup.** pg_cron calls the `cleanup` function every 10 minutes. It deletes files of printed and rejected jobs after 10 minutes, abandoned uploads after 1 hour, and anything older than 24 hours. Job metadata is deleted after 30 days.

## Security model

The guiding rule: **customers never touch tables directly, and nothing trusts the browser.**

### Database (row-level security)
| Who | Can do |
|---|---|
| `anon` (customers, the public key) | Call `shop_public(id)`, which returns name, live status, prices and whether UPI is enabled, and `job_status_public(job, token)`, which returns one job **only with its secret token**. **No table access at all.** |
| `authenticated` (shop owners) | Read their own shop and jobs; update only allowed columns: shop name, prices, accepting, UPI details, and job `status` / `reject_reason`. |
| `service_role` (Edge Functions only) | Create jobs, set plans, cleanup. |

- **Owners can't give themselves Pro.** The `plan` and `plan_expires_at` columns have no `UPDATE` grant for owners; only the billing webhook writes them.
- **A trigger enforces legal job status changes** for owners (`pending→printing→printed`, `→rejected`, `printing→pending`).
- **"Online" is computed with the database clock** (`now() - last_seen_at < 90 s`), never the PC's or phone's clock.
- **Every function is `SECURITY DEFINER` with `search_path = ''`,** and `EXECUTE` is revoked from roles that don't need it.

### Files
- The private bucket has **no insert policy**. Uploads are only possible through one-time signed URLs minted by `create-job`.
- Owners can read and delete files only under their own shop's folder. Customers can't list or download anything.

### Edge Functions
- **Every input is re-validated** with the shared rules: names (control and bidirectional characters stripped), file names, options, sizes and page counts.
- **CORS** allows only the portal's origin and the desktop app's origins.
- **No internal errors are returned to clients;** unexpected failures become a generic 500.
- **`billing-webhook` checks Razorpay's HMAC-SHA256 signature** with a constant-time comparison, is idempotent on the event ID, and matches subscriptions only by the ID stored at checkout, never by notes supplied by the client.
- **`cleanup` requires a secret header** and is called only by pg_cron.

### Desktop app
- **Strict content security policy:** scripts only from the app itself, network only to Supabase.
- **Tauri permissions are minimal:** `core:default`, plus opening only payment-checkout and project URLs in the browser.
- **Rust validates every print request.** Copies are 1 to 50, the paper is from an allow-list, the printer name has no control characters, unknown fields are rejected, and the file must carry a PDF header. Printer helpers run with a timeout and no console window.

### Privacy
- **Documents are deleted** after printing or rejection, and in all cases within 24 hours. Metadata is deleted after 30 days.
- **IP addresses are stored only as salted hashes,** used for rate limiting.
- **Customers need no account.** Their name and recent jobs are kept only in their own browser.

### Verified on the live system
- With only the public key, every read or write on `print_jobs`, `shops` and `billing_events` is **denied**, the files can't be listed or downloaded, and a wrong status token returns nothing.
- `create-job` rejects unknown shops and bad input. `cleanup` rejects calls without the secret. The billing functions answer "not configured" until the Razorpay keys are set.

## Payments

- **Customer → shop:** a `upi://pay?pa=…&pn=…&am=…&cu=INR&tn=…` link, following NPCI's UPI linking format, built from the shop's UPI ID and the computed price. It opens the customer's UPI app. **PrintMonk never receives the money,** so there's no commission and no payment-aggregator licensing.
- **Shop → PrintMonk (Pro):**
  1. `create-subscription` checks the owner's login and creates a Razorpay subscription (monthly or yearly plan), storing its ID on the shop.
  2. It returns Razorpay's hosted checkout link, which the desktop app opens in the browser.
  3. Razorpay then calls `billing-webhook` on `subscription.activated` or `subscription.charged`, which sets `plan = pro` until the period ends, plus 3 days' grace.
  4. On cancellation or halt, Pro stays until the end of the paid period.

## Plans and quotas
- **Limits:** Free allows 100 jobs a month and Pro 10,000. They're defined in `public.plan_monthly_limit()` and mirrored in `PLAN_LIMITS` (TypeScript); a unit test keeps the two in sync.
- **What counts:** jobs the shop actually received (`pending`, `printing`, `printed` or `expired`) since the 1st of the month, India time.

## Repository layout
```
apps/web/                 customer portal + website (landing, pricing, legal)
apps/desktop/             PrintMonk Desk (React UI)
apps/desktop/src-tauri/   Rust: printing, printer discovery, Tauri config
supabase/migrations/      schema, RLS, RPCs, storage policies (apply in order)
supabase/functions/       create-job, submit-job, cleanup, create-subscription, billing-webhook
scripts/                  setup-supabase.ps1, prepare-sumatra.ps1
tests/                    Vitest: shared rules, PDF building, billing helpers
docs/                     this documentation
.github/workflows/        CI (tests, typecheck, Rust), optional deploys
```

## Testing
- `npm test` runs 22 Vitest tests: validation, PDF building, UPI links and plan constants.
- `npm run test:rust` runs 10 Rust tests: SumatraPDF and `lp` arguments, request validation, PDF detection, printer-list parsing and URI decoding.
- `npm run typecheck` checks both apps. CI runs all of these on every push.
- **Not automated yet:** end-to-end tests against a running Supabase. The live flow from portal to backend to desktop to printer has been checked by hand.

## Running and deploying
- **Local development:** [README → Quick start](../README.md#quick-start-local-development)
- **Hosted:** [Vercel + Supabase](deploy-vercel.md) (recommended) or [Hostinger + Supabase](deploy-hostinger.md)
