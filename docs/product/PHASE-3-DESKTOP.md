# Phase 3: PrintMonk Desk UX and reliability

Status: implemented locally, **not released**. Version bumped to 0.3.0 in the source. A local installer was built for testing, but nothing was published.

## 1. Audit of the old print lifecycle (v0.2.0)

| # | Finding | Risk |
|---|---|---|
| A1 | SumatraPDF exiting with code 0 was reported as "Printed", and the job was marked `printed`. | It claimed physical success. Exit 0 only means the file was handed to the Windows spooler. |
| A2 | Every failure, including timeouts and non-zero exits after printing started, put the job back to `pending`. | The job was auto-printed again, either on this PC or on another PC with auto-print on. **Duplicate prints.** |
| A3 | The file was deleted as soon as the job was marked `printed`. | It could not be reprinted after a paper jam that was only noticed later. |
| A4 | No printer check before sending. | Jobs went into a queue for a printer that was offline, out of paper or jammed, and were still reported as "Printed". |
| A5 | No record of what this PC was doing. | After a crash in the middle of a print, jobs stayed in `printing` with no way to tell whether they had printed. |
| A6 | Temp files were swept only when the next print started. | PDFs of customer files could stay on disk after a crash. |
| A7 | Concurrency: a claim guard (`pending → printing` with a status condition) already existed and is correct. One print ran at a time per process. | Kept. A process-wide `PRINT_LOCK` was added in Rust. |

## 2. New model

### Stages (Rust, `src-tauri/src/lifecycle.rs`)

1. **Preflight.** Windows `Win32_Printer` is checked for WorkOffline, status and DetectedErrorState. A missing printer, or a printer that is offline, out of paper, jammed, has its door open and so on, is a **definite** failure, and nothing is sent. The shop can override with "Print anyway".
2. **Submit.** SumatraPDF runs silently with a 120 s timeout.
3. **Monitor.** The Windows print queue (`Win32_PrintJob`) is watched for up to about 45 s:
   - `spooled`: handed to the printer queue, and the job was not seen or not readable.
   - `spoolerCompleted`: the job appeared and then left the queue with no errors.
   - `queued`: the job is still waiting in the queue. The message says not to print it again.
   - A queue error such as jam, paper out, offline or user intervention gives an **uncertain** `printer_error`.

**Physical completion is never claimed.** Windows only reports what the spooler knows, and many USB and Wi-Fi printers report "done" as soon as they have the data. The UI says "Sent to printer" and asks a person to **Confirm printed**.

### Failure classes

| Class | Meaning | Examples | What happens |
|---|---|---|---|
| Definite | Nothing reached the printer | Printer not found, not ready, file could not be downloaded, invalid request, Sumatra refused to start | Job goes back to `pending`. The UI shows "safe to retry". It is **not** auto-retried on this PC. |
| Uncertain | Something may have printed | Timeout, crash after start, non-zero exit after start, queue error, any unknown error | Job **stays in `printing`** (so no PC auto-prints it) and shows under **Needs attention** with "It printed: confirm" or "Print again…" (which asks for confirmation). |

### Local print journal (`apps/desktop/src/lib/printFlow.ts`)

There is one journal per PC, kept in localStorage under `printmonk.desk.printJournal` for 3 days. It records every attempt: started, spooled, spoolerCompleted, queued, failedDefinite, failedUncertain, interrupted, and confirmed.

- **Crash recovery.** On startup, attempts still marked `started` become `interrupted`, which counts as uncertain and goes to Needs attention.
- **No automatic duplicates.** Auto-print only takes `pending` jobs that have **no** attempt recorded on this PC.
- **Status sync.** If the job reached the printer but the network failed before `printing → printed` was saved, the update is retried later instead of printing again.

### Database: no migration

Phase 3 needs **no database migration**. Job statuses keep their existing values, and every existing row and shop stays valid:

- `printed` now means "handed to the printer". Customer wording was updated to match in English and Hindi: "Sent to the printer: please collect it at the counter".
- Uncertain jobs use the existing `printing` status. The transition trigger already allows `printing → printed / pending / rejected`.
- The reprint window relies on the existing cleanup cron, which deletes files after printing. "Confirm printed" deletes the file at once.

**Rollback:** revert the desktop code, or reinstall v0.2.0. No data changes are involved. Journals left in localStorage are ignored by v0.2.0.

### Temp files

- A dedicated folder `%TEMP%\qrprint-desk` is used. Only `job-*.pdf` files are ever removed.
- The folder is swept on app start, and again before each print for files older than 10 minutes.
- Each file is deleted on drop: `TempPdf` deletes even on error paths.

## 3. UI changes

- **Header:** an Online / Reconnecting / Offline pill with the last check-in time, and an Accepting uploads switch.
- **Tabs:**
  - **Queue:** ready, safe-retry, printing here, and printing on another PC.
  - **Needs attention:** uncertain and still-queued jobs, with an explanation.
  - **Done today:** completed and rejected jobs.
- **Job card:**
  - State chip, pages, copies, colour, sides, paper and orientation, plus a sheet count.
  - "Adjust print options" for copies, colour, duplex, paper and orientation. The changes apply to this print only and the card is marked "Adjusted".
  - Per-job result messages.
  - Inline confirmations for risky actions: print again, print anyway, back to queue.
- **Printers panel:** B&W and colour printer selection, a diagnostic chip (Ready / Ready with warnings / Problem / Not found), blocking problems, queue errors and length, **Check now**, and **Print test page**. The test page is an A4 page with a border, colour swatches, a grey ramp, line widths and text sizes.
- **Shop settings:** auto-print (with a description of the once-only rule), sound, prices and UPI. The QR poster card shows the real print stage.
- **Accessibility:**
  - an aria-live announcer for new jobs and results;
  - `role=alert` for errors;
  - tab semantics and visible focus rings;
  - a reduced-motion spinner;
  - labelled inputs.

## 4. Automated tests (mocked printing, no hardware, no network)

| Suite | Tests | Covers |
|---|---|---|
| Rust `cargo test` | 32 | Lifecycle with a mock backend: seen-then-gone, never seen, still queued, paper jam, missing printer, offline, forced print, preflight error, timeout, crash, cannot start, unreadable queue, pre-existing jobs, warnings, serialisation. Also the WMI and lpstat parsers, the temp sweep, TempPdf drop, helper spawn errors, and old-client JSON compatibility. |
| `tests/print-flow.test.ts` | 23 | Claim races, double click, definite vs uncertain failures, retry modes, queued, crash recovery, corrupt journal, pruning, status sync after a network drop, reprint, and auto-print rules. |
| `tests/desk-ui.test.ts` | 12 | Each job state offers exactly the safe actions (an uncertain job never gets a one-click Print), print options shown, no "printed successfully" wording, alert and status roles, and the test-page PDF. |
| Other existing suites | 88 | Web, portal and rebrand, all unchanged and passing. |

Results at the end of Phase 3:
- `vitest`: **123/123 passed**.
- `cargo test`: **32/32 passed**.
- `cargo clippy --all-targets`: no warnings.
- `tsc` for web and desktop: clean.
- Vite builds for both apps: OK.

## 5. Needs real hardware (not automatable)

| # | Case | Expected |
|---|---|---|
| H1 | Normal print on a USB printer | "Sent to printer". Confirm it, and the job moves to Done. |
| H2 | Printer switched off or unplugged before printing | Preflight shows "Problem" or "Offline", or (for drivers that don't report it) the job stays queued and appears under Needs attention. |
| H3 | Unplug USB in the middle of a job | Queued or printer_error, then Needs attention. No automatic reprint. |
| H4 | Paper out / paper jam | Error in the queue, then Needs attention. Many inkjets do not report this to Windows, so record what each model does. |
| H5 | Wi-Fi / WSD / IPP network printer | Check whether status is reported. Many report "Idle" when unreachable. |
| H6 | Duplex and colour output, A4/Letter/Legal, landscape | Matches the job card. |
| H7 | Test page on B&W and colour printers | One page, border intact, colours correct. |
| H8 | Kill the app in the middle of a print (Task Manager) | On restart the job appears under Needs attention as interrupted, and is not reprinted. |
| H9 | Two PCs with auto-print on | Exactly one PC prints each job. The other shows "Being printed on another PC". |
| H10 | Network drop just after sending | No second print. The status syncs when the connection is back. |
| H11 | Upgrade from v0.2.0 with jobs in `pending` and `printing` | Jobs are kept. Old `printing` jobs show "Being printed on another PC" with "Back to queue…". |

## 6. Completion

| Area | Status |
|---|---|
| Lifecycle audit and new outcome model | Done |
| Preflight, queue monitoring, honest stages | Done (Windows WMI; Linux/macOS via lpstat, less detailed) |
| Duplicate protection, crash recovery, status sync | Done |
| Temp file cleanup | Done |
| Test page and diagnostics | Done |
| UI redesign and accessibility | Done (manual screen-reader pass not done) |
| Automated failure-path tests | Done |
| Real-hardware matrix H1–H11 | **Not done.** It needs a shop PC and printers. |
| Installer release | **Not done.** It waits for approval. |

**Overall: about 85%.** The remaining 15% is the hardware test matrix, a manual accessibility pass, and the approved release.
