# PrintMonk

**Scan. Upload. Print.** PrintMonk was previously called **QR Print**. Existing shops, QR posters, links and settings keep working unchanged.

An open-source print counter for print shops and cyber cafés. A customer scans the shop's QR code, picks a PDF or photos on their phone, and the job appears on the shop PC, ready to print. There's no app to install, no Wi-Fi password and no WhatsApp forwarding.

**Privacy comes first.** Customers' documents (ID cards, certificates) never sit in a public bucket. Only the shop that received a file can open it, and it is deleted automatically after printing or within 24 hours.

> Status: **MVP / early development.** The cloud flow works end to end. LAN-only mode, end-to-end encryption and payments are on the [roadmap](#roadmap).

## Documentation

Read the full documentation in [**docs/**](docs/README.md):
- [The problem and the market](docs/01-problem-and-market.md)
- [Product guide](docs/02-product-guide.md) (shops and customers)
- [Architecture and security](docs/03-architecture-and-security.md)
- [Business model and roadmap](docs/04-business-model-and-roadmap.md)

## How it works

```
 Customer phone                         Supabase                          Shop PC (PrintMonk Desk)
 ──────────────                         ────────                          ───────────────────────
 /s/<shop-id>  ── create-job ─────────► Edge Function: validates shop,
                                        rate-limits by IP, inserts job,
               ◄─ signed upload URL ──  returns a one-time upload URL
 upload PDF ─────────────────────────► private bucket "jobs"
               ── submit-job ─────────► checks it is a real PDF, counts
                                        pages, job -> "pending"  ───────► Realtime: new job appears
 /j/<job>#token ◄─ status (polling) ─── job_status_public(token)           Print -> SumatraPDF / CUPS
                                                                          job -> "printed", file deleted
                                        cleanup (cron): deletes anything
                                        left after 24 h
```

| Folder | What it is |
|---|---|
| [`apps/web`](apps/web) | Customer portal (React + Vite). Mobile-first, English and Hindi. Photos are converted to one PDF on the phone (EXIF rotation fixed, resized) |
| [`apps/desktop`](apps/desktop) | **PrintMonk Desk**, the shop app (Tauri 2: Rust + React). Live queue, silent printing, QR poster, prices |
| [`supabase/migrations`](supabase/migrations) | Schema, Row Level Security, storage policies and RPCs, with every security rule in one file |
| [`supabase/functions`](supabase/functions) | Edge Functions: `create-job`, `submit-job`, `cleanup`, plus `_shared/jobRules.ts` (validation shared with both apps) |
| [`tests`](tests) | Vitest tests for the shared rules and the PDF builder |
| [`docs/nearbyprint-review.md`](docs/nearbyprint-review.md) | The review of an earlier project that motivated this design |

## Security model

- **Customers (anon key) have no direct table access.** They can only call `shop_public()`, `job_status_public(job, token)` and the two Edge Functions.
- **Each job has a random secret token.** The token is kept in the status link's `#fragment`, which browsers never send to servers. The database stores only its SHA-256 hash.
- **Shop owners see only their own shop and jobs**, and can only make legal status changes (`pending → printing → printed`, or `rejected`). A trigger enforces this, and column privileges stop owners editing anything else.
- **Files go to a private bucket**, PDF only, 25 MB maximum. Uploads go through one-time signed URLs, and the server re-checks the PDF and counts its pages before the shop sees the job.
- **Rate limits are enforced on the server:** per IP (hashed with a salt) and per shop queue.
- **"Online" is computed with the database clock**, so the PC's and the phone's clocks don't have to agree. The desktop heartbeat runs in a Web Worker so it keeps going while the window is minimised.
- **The desktop app has a strict CSP and only `core:default` Tauri permissions.** The document reaches Rust as a raw byte body, and Rust checks it is a PDF before writing a temp file. That temp file is always deleted.

## Quick start (local development)

Requirements: Node 20+, Rust (stable), the [Supabase CLI](https://supabase.com/docs/guides/cli) and Docker. On Windows you also need the MSVC Build Tools, the usual [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), and [SumatraPDF](https://www.sumatrapdfreader.org/) for printing:

```powershell
winget install SumatraPDF.SumatraPDF
```

```powershell
npm install
supabase start                      # local Postgres, Auth, Storage, Realtime
supabase db reset                   # applies supabase/migrations
supabase functions serve            # runs create-job / submit-job / cleanup
Copy-Item .env.example .env         # then paste the anon key printed by `supabase start`
npm run dev:web                     # customer portal on http://localhost:5173
npm run dev:desktop                 # shop app (Tauri window)
```

1. In the desktop app, create an account and then a shop, for example `my-shop`.
2. Open `http://localhost:5173/s/my-shop` on your phone (use your PC's LAN IP), or scan the QR code shown in the app.
3. Upload a file. It appears in the desktop queue instantly. Pick a printer in Settings and press **Print**.

> **Windows + Rust note:** Tauri needs the **MSVC** toolchain. If `rustup show` says `windows-gnu` is your default, use `cargo +stable-x86_64-pc-windows-msvc ...` or run `rustup default stable-msvc`.

## Deploying

**Vercel + Supabase (recommended):** Vercel builds the portal on every push, and GitHub Actions deploys the backend to Supabase Cloud. The one-time setup is described in [docs/deploy-vercel.md](docs/deploy-vercel.md).

**Hostinger + Supabase:** see [docs/deploy-hostinger.md](docs/deploy-hostinger.md).

**Manual deploy to any static host:**

1. Create a Supabase project, then link it and push the schema and functions:
   ```powershell
   supabase link --project-ref <ref>
   supabase db push
   supabase functions deploy create-job --no-verify-jwt
   supabase functions deploy submit-job --no-verify-jwt
   supabase functions deploy cleanup --no-verify-jwt
   supabase secrets set IP_HASH_SALT=<random> CLEANUP_SECRET=<random> PORTAL_ORIGIN=https://print.example.com
   ```
2. Schedule cleanup: edit and run [`supabase/cron.sql.example`](supabase/cron.sql.example) once in the SQL editor.
3. Deploy `apps/web/dist` to any static host (Cloudflare Pages, Vercel, Netlify), using an SPA fallback to `index.html`.
4. Build the desktop installer with `npm run build:desktop`, with `.env` pointing at your project.
5. If you self-host Supabase on your own domain, add it to `connect-src` in [`tauri.conf.json`](apps/desktop/src-tauri/tauri.conf.json).

Optional Edge Function settings: `IP_JOBS_PER_10_MIN` (default 15) and `SHOP_MAX_OPEN_JOBS` (default 200).

## Development

```powershell
npm test               # Vitest: shared rules + PDF builder
npm run test:rust      # Rust: printing command lines, validation, parsing
npm run typecheck      # both apps
```

## Releasing the desktop app

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\prepare-sumatra.ps1   # bundles SumatraPDF (Windows)
npm run build:desktop
```

Attach the installer to the GitHub release under its versioned name **and** under both fixed names: `PrintMonk-Desk-setup.exe` (new) and `QR-Print-Desk-setup.exe` (legacy, still linked from the website and older docs). `releases/latest/download/<fixed name>` then always serves the newest version.

## Brand

Brand name, tagline, colours and the values that must never change (app identifier, portal origin, `/s/` and `/j/` routes, saved-settings keys, download names) live in [`shared/brand.ts`](shared/brand.ts), imported by both apps as `@brand`. See [docs/product/PHASE-0-AUDIT.md §6](docs/product/PHASE-0-AUDIT.md) for why.

## Roadmap

- [ ] **LAN mode**: the desktop app serves the portal on the shop Wi-Fi with a pairing token in the QR code, so it works with no internet
- [ ] **End-to-end encryption**: the phone encrypts with the shop's public key, so the server only ever stores ciphertext
- [ ] Bundle SumatraPDF in the Windows installer (GPLv3 notice included)
- [ ] PDF preview and page-range selection in the portal
- [ ] UPI payment link with per-shop pricing
- [ ] "Appear as a network printer" (IPP Everywhere / AirPrint) for walk-in laptops
- [ ] GitHub Actions: tests and signed installers for Windows, macOS and Linux

## Licence

[MIT](LICENSE). Contributions are welcome under the same licence.

SumatraPDF, which the Windows app uses for silent printing, is a separate program under GPLv3. It is not part of this repository. If you ship it inside an installer, include its licence and a link to its source code.
