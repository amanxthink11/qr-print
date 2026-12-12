# PrintMonk pilot plan: 10 to 20 print shops

Goal: learn whether PrintMonk works reliably at real counters and whether shops keep using it, before charging anyone. Every pilot shop is on the **Free plan** (100 jobs a month) and billing stays off. If a shop needs more, raising its limit is an owner decision, recorded per shop.

Start only after the pilot conditions in `LAUNCH-READINESS.md` §3 are met.

## 1. Choosing shops

- **Mix:** 10 to 20 shops: about half near colleges or coaching centres (many students, many PDFs), and the rest neighbourhood photocopy and DTP shops.
- **Needs:**
  - a Windows 10 or 11 PC near the counter, always on during opening hours;
  - a printer that already prints from that PC;
  - internet, even a mobile hotspot;
  - an owner willing to try it for 4 weeks and talk to us weekly.
- **Spread of hardware:** at least 3 printer brands (HP, Canon, Epson, Brother), at least one network or Wi-Fi printer, and at least one Windows 11 PC.
- **Avoid for now:** shops that need several counters on one account (multi-branch is not built) and shops whose only PC is shared with billing software that must never be interrupted.

## 2. Onboarding (about 30 minutes per shop, in person or on a video call)

| Step | Who | What | Done when |
|---|---|---|---|
| 1 | Us | Explain: customers scan, upload and you print. Files are deleted after printing (about 10 minutes) or within about 24 hours. PrintMonk never touches the customer's money. | The owner can explain it back. |
| 2 | Owner | Download PrintMonk Desk from the website and install. If Windows warns, choose "More info", then "Run anyway" (unsigned installer, see LAUNCH-READINESS). | The app opens. |
| 3 | Owner | Create an account with their own e-mail and password (we never ask for or type passwords), then confirm the e-mail. | Signed in. |
| 4 | Owner | Create the shop: name and shop link id. **The id never changes later.** | The shop page opens on a phone. |
| 5 | Owner | Printers panel: choose the B&W and colour printers, press Check now, then print the **Standard** and **Two-sided check** test pages. Tick "B&W only" or "One-sided only" if true. | Both test pages come out correctly. |
| 5a | Together | **If the printer shows "Offline" or "Problem" but prints from other apps** (common with WSD/Wi-Fi ports): Windows Settings → Printers → Add a printer → "The printer that I want isn't listed" → "Add a printer using a TCP/IP address" → the printer's IP (from its network page or the router) → the same driver. Then choose that queue in PrintMonk and print the Standard test page again. On the first test PC, this turned an "Offline" HP Smart Tank into a working printer straight away. | PrintMonk shows "Ready", and the test page comes out. |
| 6 | Owner | Shop settings: per-page prices (optional) and UPI ID (Pro only; skip in the pilot). | The example price looks right to the owner. |
| 7 | Owner | QR card: Customise (headline, colour, logo), then print the poster or the A5 counter cards and put them up. | Poster on the wall or counter. |
| 8 | Together | First real job from the owner's phone: upload a 2-page PDF, print it, press "Confirm printed". Then a second job: Reject it with a reason, and check what the customer's status page shows. | Both work, and the owner saw both sides. |
| 9a | Together | **Before pressing "It printed: confirm", look at the paper.** If unsure, open Windows Settings → Printers → the printer → "Open queue". A job still listed (especially "Error") has **not** printed. On the first test PC a stuck job was confirmed by mistake (LAUNCH-READINESS §6b). | The owner can open the Windows queue. |
| 9 | Together | Explain **Needs attention**. If the printer jams or the app was closed during a print, the job waits there and is never printed twice automatically. Check the tray, then "It printed: confirm" or "Print again…". | The owner can find the tab. |
| 10 | Us | Record the shop's details in the pilot sheet: PC, Windows version, printer model and connection, internet type, auto-print on or off. | Row complete. |

**Leave behind:**
- the support contact;
- a one-page printout of steps 5, 8 and 9;
- the poster.

## 3. Support during the pilot

- One support channel per shop (phone or WhatsApp number owned by you), answered within 2 hours during shop hours.
- Weekly 10-minute call in weeks 1, 2 and 4: problems, missing features, would they pay ₹199 a month for it?
- Incidents follow `docs/operations/RUNBOOK.md` §5. Any document shown to the wrong shop is SEV1 (stop the pilot, investigate).
- Never ask a shop for passwords, OTPs or remote access to their PC beyond a screen share they start themselves.

## 4. Timeline

| Week | What |
|---|---|
| 0 | Conditions met. Onboard 3 "friendly" shops first. Fix anything blocking. |
| 1 | Onboard the remaining shops (up to 20). |
| 1 to 4 | Run. Weekly metrics review (§5) and check-in calls. |
| 4 | Exit review against §6. Decide on paid launch, more pilot time, or changes. |

## 5. Metrics

All of these come from the production database, read-only, using the Supabase SQL editor or the read-only CLI. India day boundaries apply. "Pilot shops" means the pilot list, `where s.id = any(:pilot_ids)`.

| Metric | Definition | Target (4 weeks) | Source / status |
|---|---|---|---|
| **Activation** | Shop with ≥ 1 printed job within 7 days of the shop being created | ≥ 80% of pilot shops | `shops.created_at`, first `print_jobs` row with status printed. **Available.** |
| **Time to first print** | Shop created to first printed job | Median < 1 day | Same. **Available.** |
| **Weekly active shops** | ≥ 5 printed jobs in the ISO week | ≥ 70% in week 4 | `print_jobs`. **Available.** (Job rows are kept 30 days; the daily totals in `shop_daily_totals` keep counts after that.) |
| **Retention (W4)** | Shops active in week 1 that are still active in week 4 | ≥ 70% | As above. |
| **Upload success rate** | Jobs reaching pending ÷ jobs created (uploading) | ≥ 95% | `print_jobs.status`: jobs that stayed `uploading` or `expired` without `page_count` failed. **Available.** |
| **Validation rejection rate** | Rejected by `submit-job` (reason set at upload) ÷ uploads | Watch | `reject_reason` text. **Available.** |
| **Print failure rate** | Jobs that reached `printing` but not `printed` (back to pending, needs attention, expired while printing) ÷ jobs printed | ≤ 2% | Status history is **not stored**: only the final status is known. **Needs instrumentation** (a job events table, or desktop telemetry with consent). Until then: weekly question to each shop plus a count of `expired` jobs that had a `page_count`. |
| **Duplicate prints** | Shop reports of the same job printed twice | 0 | Weekly call. The local journal is per PC and is **not uploaded**. |
| **Queue latency** | `pending` reached to `printed`: p50 and p95, while the shop is online | p50 < 2 min | Needs the time the job became pending and the time it was printed. Today only `created_at` and `updated_at` (last status change) exist, so **approximate:** `updated_at - created_at` for printed jobs. |
| **Upload-to-shop latency** | Upload finished to the job visible on the desktop | < 5 s | **Not measurable server-side**: realtime delivery. Spot-check during onboarding. |
| **Shop online time** | Share of opening hours with `last_seen_at` < 90 s | ≥ 95% | Only the latest heartbeat is stored: **needs a heartbeat log** (e.g. hourly rollup). |
| **Cleanup health** | `ops_health()`: overdue files, failing deletions, last cleanup run | All 0 / < 40 min | **Available after the Phase 4 deploy.** |
| **Payments recorded** | Jobs marked paid ÷ printed jobs with an estimate. Confirmed ₹ vs estimated ₹ | Watch (adoption of the feature) | `shop_daily_stats`. **Available after the Phase 5 deploy.** |
| **Willingness to pay** | Shops answering "yes" to ₹199 a month in week 4 | ≥ 40% | Weekly call. |
| **Subscription (post-pilot)** | Free → Pro conversion, monthly churn, MRR | Not measured in the pilot | `shops.plan`, `billing_events`. Billing stays off. |

**Example: activation and weekly actives**

```sql
-- Activation within 7 days
select s.id,
       min(j.created_at) filter (where j.status = 'printed') as first_print,
       (min(j.created_at) filter (where j.status = 'printed')) < s.created_at + interval '7 days' as activated
from public.shops s left join public.print_jobs j on j.shop_id = s.id
where s.id = any(:pilot_ids)
group by s.id, s.created_at;

-- Printed jobs per shop per ISO week (India time)
select s.id, date_trunc('week', j.created_at at time zone 'Asia/Kolkata')::date as week, count(*) as printed
from public.shops s join public.print_jobs j on j.shop_id = s.id and j.status = 'printed'
where s.id = any(:pilot_ids)
group by 1, 2 order by 1, 2;
```

**Instrumentation to add before or early in the pilot** (needs approval, small migration):
- `job_events` (job id, from-status, to-status, at), written by a trigger. This gives exact failure rates and latency without personal data.
- An hourly heartbeat rollup per shop.

## 6. Exit criteria (week 4)

| Result | Then |
|---|---|
| Activation ≥ 80%, W4 retention ≥ 70%, print failure ≤ 2%, **zero** wrong-shop exposures, **zero** confirmed automatic duplicate prints, ≥ 40% willing to pay | Prepare the paid launch: close the `LAUNCH-READINESS.md` §4 blockers. |
| Reliability targets missed | Fix and extend the pilot by 2 to 4 weeks. Do not charge. |
| Any SEV1 | Stop. Incident process. Restart only after the fix and a review. |

## 7. Razorpay test-mode checklist (before any paid launch; billing stays off in the pilot)

With **test** keys only (`RAZORPAY_KEY_ID`/`SECRET` from test mode, a test plan id per interval, and a test webhook secret), on a staging project or with production billing secrets set only for the test window:

1. Monthly: `create-subscription` → checkout link → pay with a Razorpay test UPI ID or test card. Expect `subscription.activated` and `.charged`, the shop on Pro, and `plan_expires_at` = period end + 3 days.
2. Duplicate: resend the same webhook from the dashboard. Expect outcome `duplicate` and no change.
3. Out of order: resend an older event after a newer one. Expect `stale` and no change.
4. Failure retry: make the database update fail once (e.g. revoke a grant on staging). Expect 500, a visible error row and an alert. Restore it, and Razorpay's retry applies it.
5. Cancel in the dashboard: `subscription.cancelled`. Pro stays until period end, then the shop is effectively Free.
6. Halted (failed renewal), paused and resumed.
7. Yearly plan: activation and expiry.
8. A wrong signature gets 401. An unknown subscription is recorded, with no plan change.
9. The desktop PlanCard reflects each state within 10 seconds of the webhook.

**Real-payment tests (live keys, only with your explicit approval):** one minimum-amount live subscription, then cancel and refund, checking the e-mail receipts, the GST invoice (if registered) and the settlement report.

## 8. Verified so far (12 December 2026, first test PC)

| Item | Result |
|---|---|
| Installer: upgrade from "QR Print Desk 0.2.0" to "PrintMonk Desk 0.3.0" (silent) | Passed |
| Printer discovery and diagnostics (offline, queue error, ready) match Windows | Passed |
| Refuses offline and missing printers without sending anything | Passed (0 paper) |
| Standard test page (colour) | Passed, confirmed on paper by the owner |
| 2 copies, landscape, B&W, page range "2" of 3 | Passed, confirmed on paper by the owner (2 sheets) |
| Reported stage matches the Windows spooler | Passed (independent observer) |
| Two-sided, jam, paper out, power off mid-job, Windows 11, sign-in surviving a real 0.2.0 upgrade | **Not yet tested.** Do these on the first 3 pilot PCs (LAUNCH-READINESS §8 B7). |

Test PC:
- Windows 10 Pro;
- HP Smart Tank 580-590 series (PCL-3 V4 driver);
- WSD port went Offline; worked through a TCP/IP 9100 port.

Paper used: 3 A4 sheets.
## 9. Hardware test kit (repeatable, synthetic documents only)

```powershell
node tests/hardware/make-fixture.mjs "$env:TEMP\pm-fixture.pdf"
cd apps\desktop\src-tauri
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'
$env:PRINTMONK_SUMATRA = "$env:LOCALAPPDATA\PrintMonk Desk\sumatra\SumatraPDF.exe"
$env:PM_HW_PDF = "$env:TEMP\pm-fixture.pdf"
$env:PM_HW_PRINTER = '<printer name>'
$env:PM_HW_DIAG_ONLY = '1'    # diagnostics only; remove to print
cargo test hardware_print -- --ignored --nocapture
```

Options:
- `PM_HW_PAGES=2`, `PM_HW_COPIES=2`, `PM_HW_ORIENTATION=landscape`, `PM_HW_COLOR=0|1`, `PM_HW_DUPLEX=1`, `PM_HW_PAPER=A4|Letter|Legal`.
- The test prints `DIAGNOSTICS`, `OUTCOME` or `FAILURE`, and `ELAPSED_MS`. Write down what actually came out of the printer next to it.