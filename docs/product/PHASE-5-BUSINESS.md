# Phase 5: shop business features

Status: implemented and tested locally. **Not deployed.** The migration, the Edge Functions, the portal and a desktop release each need approval.

Plan entitlements are unchanged:
- Free: 100 jobs a month.
- Pro: 10,000 jobs a month, at ₹199 a month or ₹1,499 a year.

Multi-branch management and the ₹499 Business plan exist only as a [specification](SPEC-BUSINESS-PLAN.md) behind feature flags that are off. There is no Starter plan.

## 1. Feature status

| Feature | Status | Notes |
|---|---|---|
| Manual UPI payment confirmation | **Done** | Desktop job card: "Mark paid…" asks for a method (UPI, cash or other) and the amount received (defaults to the estimate). It also offers "Not received" and "Undo". |
| Paid / unpaid / unverified states | **Done** | `payment_status` on each job. *Unverified* only comes from the customer ("I have paid" on the status page). *Paid* only comes from the shop. A database trigger enforces both rules. **Opening the UPI link changes nothing.** |
| Daily counts, pages, sheets, estimated revenue | **Done** | Desktop **Reports** tab: Today, 7 days or 30 days. Shows jobs received, printed and rejected, pages printed (sides × copies), sheets used, **estimated charges**, **payments received** and **not marked paid**. These are shown separately and never added together. |
| Configurable per-page pricing | **Done** | B&W and colour per page (existing), plus new two-sided rates per side and Letter and Legal surcharges per sheet. The editor shows a live worked example. Input is parsed to whole paise, with no floating-point error. |
| Frozen estimate per job | **Done** | `submit-job` computes it from the shop's prices at upload time, so changing prices later does not rewrite past jobs. |
| QR poster customisation | **Done** | Headline, sub-line, 6 accent colours, a logo (PNG or JPG, under 300 KB), an optional price list and UPI note, and either an A4 poster or two A5 counter cards on one A4 sheet with a cut line. There is an on-screen preview. The QR code always encodes the unchanged `/s/<shopId>` link. |
| Printer test and configuration tools | **Done** | Three test pages: standard, a two-sided check (FRONT and BACK with arrows), and margins and scaling (mm rulers plus a 100 mm square). Each printer can be marked "B&W only" or "one-sided only", and jobs that need more show a warning. This adds to the Phase 3 diagnostics. |
| Page-range selection | **Done** | Portal: "Pages to print: All or Choose" (e.g. `1-3, 5, 8-`), validated against the real page count, with a live estimate. The server validates again in `create-job` and `submit-job`. The shop can override it per print. Rust passes it to SumatraPDF (`-print-settings 1-3,5,…`) and CUPS (`-P`). |
| Print preview | **Done (desktop)** | The "Preview" button renders up to 12 thumbnails of the pages that will print. pdf.js (444 kB plus worker) loads **only** when a preview opens: the main bundle grew by about 30 kB, and the portal is unchanged. |
| Usage and subscription indicators | **Done** | Header chip ("Free · 63/100 jobs"). The plan card shows jobs left, the reset date and days to reset (India calendar month), a warning at 80%, and a "limit reached" notice. On Pro it shows days until paid-until. |
| Multi-branch / Business ₹499 | **Spec only** | `shared/features.ts` flags are off, and a test forbids Business pricing or a Starter plan in product code. |

## 2. Calculations (deterministic, integers only)

- **Pages printed** = selected pages × copies, counted as printed sides.
- **Sheets** = (two-sided ? ⌈pages ÷ 2⌉ : pages) × copies. Every copy starts on a new sheet.
- **Estimate** = sides × rate per side + sheets × paper surcharge.
  - The rate per side is the two-sided rate when one is set and the job is two-sided. Otherwise it is the one-sided rate.
  - A4 never has a surcharge.
  - No price set means **no estimate**, never zero.
- Page ranges are merged and normalised (`5,1-3,2-4` becomes `1-5`). Selecting every page is stored as "all".
- Reports use the India day a job arrived. Payments are counted on the job's day.

The same sheet formula is in TypeScript (`sheetsFor`) and SQL (`job_sheets`). A test compares them across 248 combinations.

## 3. Database

**Migration `supabase/migrations/20261214000000_phase5_business.sql`.** It is additive.

- `shops`: `price_bw_duplex_paise`, `price_color_duplex_paise`, `price_letter_extra_paise`, `price_legal_extra_paise`. Owners can update them.
- `print_jobs`: `page_ranges`, `selected_pages`, `estimated_paise`, `payment_status` (default `unpaid`), `payment_method`, `payment_amount_paise`, `payment_claimed_at`, `payment_confirmed_at`.
  - A consistency check: paid ⇔ confirmed, and paid needs a method and an amount.
  - Owners can update only status, method and amount. Times are set by the trigger.
- Trigger `enforce_payment_change`: owners cannot create "unverified", cannot record payment during upload, and undo clears the fields. Payment changes do not move `updated_at` (the reprint window).
- RPC `job_claim_payment(job, token)` (anon): unpaid → unverified only, for pending, printing or printed jobs.
- RPC `shop_daily_stats(from, to)` (owner only, at most 92 days), plus `job_day_figures` (service role).
- Table `shop_daily_totals`: before job details are deleted at 30 days, `purge_expired_metadata` rolls their **numbers** (no names, no files) into daily totals, so reports outlive the 30-day retention.
- `shop_public` and `job_status_public` are recreated with the new fields, with the same names and arguments.

**Rollback:** `supabase/rollback/20261214000000_down.sql`.
1. Redeploy the Phase 4 functions, portal and desktop.
2. Run the script.
3. Remove the migration row.

To undo both phases, roll back Phase 5 before Phase 4. Export `shop_daily_totals` first if you need the figures. A test runs the rollback for real and re-applies the migration.

## 4. Tests and builds

| Suite | Tests | Covers |
|---|---|---|
| `tests/business.test.ts` | 46 | Range parsing and resolution. A charge table (copies, duplex, odd pages, colour, Letter and Legal surcharges, 300×50 maximum). An exhaustive sweep against a reference formula. Rupee parsing. Reports. Usage indicators. Poster options, logo and A4/A5. Test pages. Printer warnings. Old settings still load. Plan and flag guards. |
| `tests/db-business.test.ts` | 16 | Customer claim (token only, never for rejected or uploading jobs). Shop confirm and undo. Amount differing from the estimate. Required method and amount. No forged claims. Column privileges. Other shops and anon blocked. `updated_at` untouched. Status-page fields. SQL/TS sheet parity. Daily stats (estimates vs confirmed, page ranges, India day boundary, tenant isolation, range limits). Rollup survives the 30-day purge without double counting. Rollback. |
| `tests/desk-ui.test.ts` | +6 | Payment bar in each state (never shows "Paid" before the shop confirms). Page-range display. Printer warning. Preview action. |
| `tests/security-units.test.ts` | updated | The UPI link has no click handler, the portal's only payment call is the claim, and the claim RPC can only set "unverified". |
| Rust | 37 (+3) | Range validation and normalisation, SumatraPDF and CUPS arguments, old requests without `pages`. |

Results:
- `vitest`: **262/262 passed** (15 files).
- `cargo test`: **37/37 passed**.
- `cargo clippy --all-targets`: clean.
- `tsc` for web and desktop: clean.
- `deno check` on all 6 functions: clean.
- Vite builds for web and desktop: OK.

## 5. Known limitations

- **Not verified in the running desktop app or on real printers.** The window was minimized during this session. Page-range printing, the two-sided test page, preview rendering under the app's CSP, and poster output need a hands-on check (add them to the Phase 3 hardware matrix).
- Reports and "Payments received" depend on the shop marking jobs paid. PrintMonk never sees UPI money, and the figures say so.
- Reports use the **customer's** options. Copies or pages the shop changes at print time are not recorded on the server, and the estimate is frozen at upload.
- Payments are counted on the day the job arrived, not the day the money was received.
- Preview is desktop only. The portal shows the page count and range but no thumbnails, to keep phones fast.
- Preview needs the file, which is deleted about 10 minutes after printing.
- Printed posters are English only, because the built-in PDF fonts cannot draw Hindi. "A5" means two cards on one A4 sheet, since A5 paper is not a supported tray size.
- Printer abilities (B&W only, one-sided only) are entered by hand. Windows does not report them reliably.
- Payment amounts are whatever the shop enters. There is no reconciliation with bank or UPI statements.
- The production database still lacks this migration. Until it is applied, the desktop Reports tab shows "Could not load the report", and payment buttons will fail.

## 6. Changed files

**New**
- `supabase/migrations/20261214000000_phase5_business.sql`
- `supabase/rollback/20261214000000_down.sql`
- `shared/features.ts`
- `apps/desktop/src/components/PaymentBar.tsx`
- `apps/desktop/src/components/PricingEditor.tsx`
- `apps/desktop/src/components/ReportsPanel.tsx`
- `apps/desktop/src/components/PreviewModal.tsx`
- `apps/desktop/src/lib/reports.ts`
- `apps/desktop/src/lib/useBilling.ts`
- `tests/business.test.ts`
- `tests/db-business.test.ts`
- `docs/product/PHASE-5-BUSINESS.md`
- `docs/product/SPEC-BUSINESS-PLAN.md`

**Changed**
- `supabase/functions/_shared/jobRules.ts`: page ranges, pricing, payment types, rupee parsing.
- `supabase/functions/create-job` and `supabase/functions/submit-job`.
- `apps/web/src/lib/api.ts` and `apps/web/src/lib/i18n.ts` (English and Hindi).
- `apps/web/src/pages/ShopUpload.tsx` and `apps/web/src/pages/JobStatus.tsx`.
- `apps/web/src/styles.css`.
- Desktop components: `Dashboard.tsx`, `JobCard.tsx`, `PlanCard.tsx`, `PrintersPanel.tsx`, `QrCard.tsx`, `SettingsPanel.tsx`, and `styles.css`.
- Desktop libraries: `poster.ts`, `printFlow.ts`, `printing.ts`, `settings.ts`, `supabase.ts`, `testPage.ts`, and `useJobQueue.ts`.
- `apps/desktop/src-tauri/src/printing.rs`.
- `apps/desktop/package.json` (adds `pdfjs-dist`).
- `tests/db-authz.test.ts`, `tests/desk-ui.test.ts` and `tests/security-units.test.ts`.
- `docs/README.md`.

## 7. Completion

**About 85%.** All requested features are implemented and covered by automated tests. The remaining 15%:
- a hands-on check in the desktop app and on real printers (page ranges, the two-sided test, preview, posters);
- the approved production rollout: the Phase 4 and Phase 5 migrations and functions, then the portal and a desktop release.
