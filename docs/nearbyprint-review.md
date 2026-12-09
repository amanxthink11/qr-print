# NearbyPrint (imnootan/nearbyprint-web): review and from-scratch plan

Reviewed 2026-12-09 at commit `bdf84b6`. The repo has 27 commits since 2026-11-21, one release (v2.0), 16 stars and 1 open issue.

## 1. What the project is

It is a print-shop tool. A customer scans a QR code, uploads a document from their phone, and the shop PC prints it with no cables and no Wi-Fi password.

| Part | Tech | Files |
|---|---|---|
| Desktop app for the shop counter | Tauri 2 (Rust and React) | `src-tauri/src/main.rs` (7,478 lines), `src/App.tsx` (134 KB) |
| LAN print server | axum on `0.0.0.0:8631`. Serves IPP, so the PC shows up as a network printer (mDNS/AirPrint), plus a web upload portal | `main.rs`, `src-tauri/src/portal.html` (100 KB) |
| Cloud upload portal | React on Cloudflare or Vercel, backed by Supabase (Postgres, Storage, Auth) | `src/CustomerUploadPortal.tsx` (90 KB) |
| Silent printing | Bundled SumatraPDF.exe (20 MB, committed to git) | `src-tauri/bin/` |
| Extras | Landing page, tools such as ID-card scanning (`cardDetector.ts`), admin panel, donations | `src/pages/*`, `AdminPanel.tsx` |

**Cloud flow:** the phone uploads to the public `temp_docs` bucket and inserts a row into `print_jobs`. The desktop polls Supabase every 3 seconds, downloads `file_url`, prints it with SumatraPDF, then deletes the file.

**LAN flow:** the phone opens `http://<pc-ip>:8631/portal` and POSTs to `/api/web-print`. The job is queued in memory on the PC and printed from there.

## 2. Critical security problems

These matter a lot because customers upload Aadhaar, PAN and ID cards, and the app even has an ID-card scanning feature.

1. **Anyone can read every customer's documents.** In `supabase_admin_security.sql` the policy "Customer read own session print_jobs" is `FOR SELECT TO anon USING (true)`. The anon key is public by design (`src/supabaseClient.ts`), so anyone can run `select * from print_jobs` and get every `file_url` from every shop. The bucket is public (`getPublicUrl`), so those URLs download directly.
2. **Anyone can make any shop print anything.** "Customer insert print_jobs" uses `WITH CHECK (true)`. An attacker can insert rows with any `shop_unique_id`, any `status` and any `file_url`, including a URL outside Supabase. The desktop calls `fetch(job.file_url)` on it (`App.tsx:1234`), and when auto-print is on it prints the result immediately.
3. **The rate limit is client-side only.** The "3 pending jobs" check (`CustomerUploadPortal.tsx:1251`) is keyed on a `client_session_id` the client creates itself. The 5 MB limit is also checked only in the browser.
4. **All shop records are public.** `shops` has `FOR SELECT TO anon USING (true)`, which exposes `user_id`, owner names and every shop ID.
5. **The LAN server has no authentication.** `/api/web-print` and the relay endpoint accept jobs from any device on the network. The body limit is **1 GiB** and each request is buffered fully in RAM as `Bytes`, so a few parallel uploads can exhaust memory.
6. **The firewall rules use `profile=any`** (`scripts/enable-firewall.ps1`, `ensure_windows_firewall_rules`). Port 8631 is therefore open on public or café networks as well, not only the shop's private network.
7. **Tauri CSP is disabled** (`"csp": null` in `tauri.conf.json`). If a remote page or a malicious filename ever ends up injected into the webview, nothing limits what its script can do.
8. **Uploaded files never expire.** A file is deleted only when the shop accepts or rejects the job. If the shop never opens the app, the documents stay public indefinitely. There is no TTL job or storage lifecycle.
9. **Storage policies are missing from the repo.** The shop deletes files from the client (`deleteTempDoc`). That only works if delete is allowed in RLS, and possibly for anon too. Nobody can audit this, because the bucket policies aren't committed.

## 3. Bugs and correctness problems

- **Print settings are packed into the customer name.** The portal writes `Name [2 Copies · Color · A4 (portrait) · Duplex]` into `customer_name`. The desktop then guesses colour with `/color/i.test(customerName)` (`App.tsx:483`). A customer called "Colorado" gets colour, and copies, paper size, orientation and duplex are lost for cloud jobs.
- **Page count is hard-coded.** `pages: 1` appears everywhere, so you can't price jobs or show a preview count.
- **Side effects run inside a React state updater.** Auto-print calls `handleAcceptCloudJob` from inside the `setJobs(prev => ...)` callback (`App.tsx:518`). Updaters can run twice (StrictMode, concurrent rendering), which risks double prints that the `inFlight` set only partly prevents.
- **Polling every 3 seconds for each open shop** adds DB load and cost. Supabase Realtime is already configured but not used for this.
- **Online status depends on the shop PC's clock.** This is the open issue #1 ("Counter Offline"). The heartbeat stores the PC's own time, the phone compares it with the phone's clock, and WebView throttles `setInterval` while the window is minimised. A proposed fix is attached to that issue as a zip; I didn't download or run it.
- **The default shop is the author's.** With no `?shop=` the portal falls back to `'nootan_prints'` (`CustomerUploadPortal.tsx:283`), and similar defaults appear in `App.tsx:218-229`. A broken QR code sends customers' documents to the author's shop.
- **Jobs live only in memory.** If the desktop app restarts, the queue is lost, and spooled files stay in `%TEMP%\nearbyprint-jobs`.
- **Storage upload uses `upsert: true`.** If two uploads land on the same path (same millisecond and filename) the second overwrites the first.
- **Version numbers disagree:** `package.json` says 0.1.0, `tauri.conf.json` 0.1.0, `Cargo.toml` 0.2.0 and the release v2.0. Tauri dependencies are pinned to `2.0.0-beta` ranges.

## 4. Maintainability and open-source readiness

- **There is no LICENSE file**, so legally it isn't open source and forks have no rights. It also ships SumatraPDF, which is GPLv3; redistributing it means meeting the GPL terms.
- **There is no README** at the repo root. The SQL for the `shops` and `print_jobs` tables and the storage bucket is missing, so a fresh setup can't be reproduced.
- **The files are huge:** `App.tsx` is 134 KB, `main.rs` is 7.5k lines and `portal.html` 100 KB. There are also **two separate customer portals**, the React one and the HTML one served on the LAN, which drift apart.
- **Personal data is hard-coded:** the admin email in SQL and TS, a UPI ID, the Supabase project URL, and fix-up scripts for the author's own machine (`fixup/*.ps1`, which mention "HP LaserJet (Shop)" and "Yogeshwar").
- **There's a 20 MB binary in git.** Download it at build time instead, or use Git LFS.
- **There's no CI and no frontend tests.** On the plus side, the Rust side has good unit tests for IPP and the relay.
- **Printing is Windows-only** in practice, through SumatraPDF. A `lp`/CUPS path exists but is secondary.

**What it does well, worth keeping:** a real IPP server so the shop PC shows up as a printer (AirPrint/mDNS), silent printing with SumatraPDF, a good ID-card auto-crop UX, a Hindi/English portal, and thorough Rust tests.

## 5. Similar projects found online

There is no mature open-source project that does exactly this (QR upload to a print-shop counter), so the gap is real.

- [QR Print Station](https://mintlify.wiki/hxmz-axfn07/qr-printing-sfw/introduction) is the closest match. It's a self-hosted Python intake server for small print shops (QR code, upload, admin dashboard), LAN-only. I couldn't confirm its source repository.
- [httprint](https://github.com/httprint/httprint): a web upload-and-print interface in Docker, with access codes and rate limits. It's a good reference for the access-code idea.
- [fine-print](https://scout-kit.github.io/fine-print/): a photo-print kiosk with a captive portal for guest uploads.
- [PAPPL](https://www.msweet.org/pappl) / [LPrint](https://www.github.com/michaelrsweet/lprint) and [ipp-printer-app (Rust)](https://docs.rs/crate/ipp-printer-app/0.1.0/source/README.md) are proper IPP Everywhere/AirPrint printer-app frameworks. Use them as references for the "PC appears as a printer" feature instead of hand-rolling 2,000+ lines of IPP.
- [ipp-usb](https://pkg.go.dev/github.com/OpenPrinting/ipp-usb) / [CUPS](https://raw.githubusercontent.com/OpenPrinting/cups/master/README.md) cover driverless printing on Linux.
- [pdf-lib](https://github.com/hopding/pdf-lib) and [PDF.js](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html) can count pages, preview, and combine images into a PDF on the phone itself.

## 6. Recommended design if you build it from scratch

### Core principles
1. **Documents are private by default.** Store them in a private bucket, hand out short-lived signed URLs, and auto-delete after N hours.
2. **Optional end-to-end encryption, the feature that would set it apart.** Each shop's desktop app generates a keypair, and the QR code carries the shop's public key. The phone encrypts the file with WebCrypto before uploading, so the server only ever stores ciphertext. That's a strong privacy pitch for ID documents.
3. **The server decides, not the client.** Jobs are created only through one Edge Function or API, which validates the shop, size, MIME type and page count, enforces IP rate limits, stores the file and inserts the row.
4. **Print options are structured fields** (`copies`, `color`, `paper`, `duplex`, `pages`, `orientation` as JSONB or columns), never text in a name field.

### Architecture
```
apps/
  web/        Customer portal + landing (Vite/React or SvelteKit) - ONE portal, also bundled into desktop for LAN mode
  desktop/    Tauri 2 shop agent (Rust): job queue (SQLite), print backends, LAN server
  api/        Supabase Edge Functions (create-job, sign-download, heartbeat) OR a small Go/Node server for self-hosting
packages/
  shared/     Types, job schema (zod), i18n strings
supabase/
  migrations/ ALL tables, RLS, storage policies, pg_cron cleanup - reproducible with `supabase db reset`
```

### Data rules (Supabase)
- `shops`: anon can call only a `shop_public(shop_id)` RPC that returns `{name, is_live}`. Liveness is computed with `now()` on the server.
- `print_jobs`: **no anon SELECT or INSERT.** Inserts go through the Edge Function only. The customer gets a random `job_token` and can check status only with that token.
- Storage bucket is **private**. The shop downloads through a signed URL. pg_cron deletes files and rows older than 24 hours.
- The shop app subscribes with **Realtime** `postgres_changes` filtered by its `shop_id` instead of polling.

### Desktop agent
- Keep jobs in SQLite so the queue survives restarts, and clean temp files on startup.
- **LAN server:** bind only to private-network interfaces, use a **random pairing token in the QR URL** (`/u/<token>`), stream uploads to disk with a 50 MB cap, rate-limit per IP, and open the firewall for the **private profile only**.
- **Print backends** behind a trait: SumatraPDF on Windows, `lp` on Linux/macOS (CUPS). Fetch the SumatraPDF binary at build time, and include its licence notice.
- Turn on a strict Tauri CSP, and only download from your own storage domain.

### Customer portal
- Use pdf.js to show the page count and a preview, and to show the price if the shop sets per-page rates.
- Convert images to PDF on the phone with pdf-lib, and keep the ID-card crop tool.
- Add a UPI intent deep link for payment, optional and shop-configured.
- Use i18n files, not inline strings.

### Open-source hygiene
- Pick a licence on day one. **AGPL-3.0** stops a closed SaaS fork; **MIT/Apache-2.0** gets the widest adoption.
- Add a README with screenshots, a one-command self-host (`supabase start` or docker-compose), `.env.example`, CONTRIBUTING, SECURITY.md, and GitHub Actions that build the desktop installers and run tests.
- Keep personal config (emails, UPI, project URLs) out of the code entirely and put it in env or the database.

### Suggested MVP order
1. Supabase migrations, the create-job Edge Function and a private bucket with TTL cleanup.
2. Customer portal: upload, options, page count, job status by token.
3. Desktop agent: login, Realtime queue, accept or reject, SumatraPDF print, auto-delete.
4. LAN mode with a pairing token, which works offline with no cloud.
5. E2E encryption, pricing/UPI, and the IPP "virtual printer" feature last, since it's the most complex.
