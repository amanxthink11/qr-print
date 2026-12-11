//! Print lifecycle: preflight -> submit -> spooler monitoring -> outcome.
//!
//! Honesty rules (Phase 3):
//! * A helper process exiting with code 0 only means the job was *submitted*.
//!   We never report that paper came out. The best we can say automatically is
//!   that the operating system's print spooler accepted or finished the job.
//! * Every failure is classified as **definite** (nothing reached the printer,
//!   safe to retry automatically or with one click) or **uncertain** (some or
//!   all pages may have printed: a person must decide before printing again).
//!
//! The logic is generic over [`Backend`], so it is unit-tested with a mocked
//! printer (see the tests at the bottom). Real printers implement it in
//! `printing.rs`.

use serde::Serialize;
use std::collections::BTreeSet;
use std::time::Duration;

/// What the printer reports before we send anything.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct PrinterState {
    pub found: bool,
    /// Hard problems: printing now would certainly fail or wait forever.
    pub blocking: Vec<String>,
    /// Soft problems worth showing (low paper, low toner, unknown status).
    pub warnings: Vec<String>,
}

/// One job in the OS print queue.
#[derive(Debug, Clone, PartialEq)]
pub struct SpoolJob {
    pub id: u32,
    /// Human-readable problems reported by the spooler for this job.
    pub errors: Vec<String>,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum SubmitResult {
    /// The helper finished normally: the job was handed to the spooler.
    Submitted { spool_hint: Option<String> },
    /// The helper could not even start, or rejected the job before printing.
    /// Nothing reached the printer.
    RejectedBeforePrinting(String),
    /// The helper ended badly after it may have started sending pages.
    FailedAfterStart(String),
    /// The helper was killed after the timeout: state unknown.
    TimedOut(String),
}

pub trait Backend {
    fn preflight(&self, printer: &str) -> Result<PrinterState, String>;
    /// Jobs currently in this printer's queue.
    fn queue(&self, printer: &str) -> Result<Vec<SpoolJob>, String>;
    fn submit(&self, file: &std::path::Path) -> SubmitResult;
    fn sleep(&self, d: Duration);
}

#[derive(Debug, Clone, Copy)]
pub struct MonitorConfig {
    pub poll: Duration,
    /// How many polls to wait for our job to show up in the queue.
    pub appear_polls: u32,
    /// Total polls before giving up and reporting "still queued".
    pub max_polls: u32,
}

impl Default for MonitorConfig {
    fn default() -> Self {
        Self { poll: Duration::from_millis(1000), appear_polls: 5, max_polls: 45 }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    /// Submitted and accepted by the OS, but it left the queue too fast for us
    /// to observe (or the queue can't be read). Physical result unknown.
    Spooled,
    /// We saw the job in the queue and it left without any error: the spooler
    /// finished sending it to the printer. Physical result still not proven.
    SpoolerCompleted,
    /// Still waiting in the OS queue at the end of monitoring (printer busy,
    /// paused or offline). It may print later on its own: do not resend.
    Queued,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrintOutcome {
    pub stage: Stage,
    pub detail: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum FailureKind {
    /// Nothing reached the printer. Safe to retry.
    Definite,
    /// Pages may have printed. Never retry automatically.
    Uncertain,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrintFailure {
    pub kind: FailureKind,
    /// Stable machine-readable code for the UI.
    pub code: String,
    pub message: String,
}

impl PrintFailure {
    pub fn definite(code: &str, message: impl Into<String>) -> Self {
        Self { kind: FailureKind::Definite, code: code.into(), message: message.into() }
    }
    pub fn uncertain(code: &str, message: impl Into<String>) -> Self {
        Self { kind: FailureKind::Uncertain, code: code.into(), message: message.into() }
    }
}

/// Runs one print through `backend`. `printer` is the resolved queue name.
pub fn run<B: Backend>(
    backend: &B,
    printer: &str,
    file: &std::path::Path,
    cfg: MonitorConfig,
    force: bool,
) -> Result<PrintOutcome, PrintFailure> {
    // 1. Preflight: refuse to send to a printer that is missing or clearly down.
    let mut state = backend
        .preflight(printer)
        .map_err(|e| PrintFailure::definite("preflight_failed", format!("Could not check the printer: {e}")))?;
    if !state.found {
        return Err(PrintFailure::definite("printer_not_found", format!("Printer \"{printer}\" was not found. Choose another printer in Settings.")));
    }
    if !state.blocking.is_empty() && force {
        // The owner checked the printer and chose to print anyway.
        let blocking = std::mem::take(&mut state.blocking);
        state.warnings.extend(blocking.into_iter().map(|b| format!("Printer reported: {b} (printed anyway)")));
    }
    if !state.blocking.is_empty() {
        return Err(PrintFailure::definite(
            "printer_not_ready",
            format!("Printer is not ready: {}. Nothing was sent.", state.blocking.join(", ")),
        ));
    }

    // 2. Remember what was already queued, so we can recognise our own job.
    //    (Prints are serialised by the caller, so "new" jobs are ours.)
    let before: BTreeSet<u32> = backend.queue(printer).unwrap_or_default().iter().map(|j| j.id).collect();

    // 3. Submit.
    let hint = match backend.submit(file) {
        SubmitResult::Submitted { spool_hint } => spool_hint,
        SubmitResult::RejectedBeforePrinting(m) => return Err(PrintFailure::definite("submit_rejected", m)),
        SubmitResult::FailedAfterStart(m) => {
            return Err(PrintFailure::uncertain(
                "submit_failed",
                format!("{m}. Some pages may have printed: check the printer before printing again."),
            ))
        }
        SubmitResult::TimedOut(m) => {
            return Err(PrintFailure::uncertain(
                "timeout",
                format!("{m}. The job may still print: check the printer and its queue before printing again."),
            ))
        }
    };

    // 4. Watch the spooler.
    let mut seen: BTreeSet<u32> = BTreeSet::new();
    let mut last_status = String::new();
    for poll in 0..cfg.max_polls {
        backend.sleep(cfg.poll);
        let Ok(jobs) = backend.queue(printer) else {
            // Queue unreadable: we know the job was submitted, nothing more.
            return Ok(PrintOutcome {
                stage: Stage::Spooled,
                detail: "Sent to the printer. The print queue could not be read to follow it.".into(),
                warnings: state.warnings,
            });
        };
        let ours: Vec<&SpoolJob> = jobs.iter().filter(|j| !before.contains(&j.id)).collect();
        for j in &ours {
            seen.insert(j.id);
            if !j.errors.is_empty() {
                return Err(PrintFailure::uncertain(
                    "printer_error",
                    format!(
                        "The printer reported a problem: {}. Fix it at the printer; the job may continue by itself. Do not print again until you have checked.",
                        j.errors.join(", ")
                    ),
                ));
            }
            last_status = j.status.clone();
        }
        if ours.is_empty() {
            if !seen.is_empty() {
                return Ok(PrintOutcome {
                    stage: Stage::SpoolerCompleted,
                    detail: "The print queue finished sending this job to the printer.".into(),
                    warnings: state.warnings,
                });
            }
            if poll + 1 >= cfg.appear_polls {
                return Ok(PrintOutcome {
                    stage: Stage::Spooled,
                    detail: match &hint {
                        Some(h) => format!("Sent to the printer ({h})."),
                        None => "Sent to the printer.".into(),
                    },
                    warnings: state.warnings,
                });
            }
        }
    }

    Ok(PrintOutcome {
        stage: Stage::Queued,
        detail: format!(
            "Still waiting in the printer queue{}. It may print by itself once the printer is ready: do not print it again.",
            if last_status.is_empty() { String::new() } else { format!(" ({last_status})") }
        ),
        warnings: state.warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::path::Path;

    /// Scripted printer: preflight state, a submit result, and the queue seen
    /// on each successive call to `queue()`.
    struct Mock {
        state: Result<PrinterState, String>,
        submit: SubmitResult,
        queues: RefCell<Vec<Result<Vec<SpoolJob>, String>>>,
        submitted: RefCell<u32>,
        sleeps: RefCell<u32>,
    }

    impl Mock {
        fn new(submit: SubmitResult, queues: Vec<Result<Vec<SpoolJob>, String>>) -> Self {
            Mock {
                state: Ok(PrinterState { found: true, ..Default::default() }),
                submit,
                queues: RefCell::new(queues),
                submitted: RefCell::new(0),
                sleeps: RefCell::new(0),
            }
        }
    }

    impl Backend for Mock {
        fn preflight(&self, _p: &str) -> Result<PrinterState, String> {
            self.state.clone()
        }
        fn queue(&self, _p: &str) -> Result<Vec<SpoolJob>, String> {
            let mut q = self.queues.borrow_mut();
            if q.len() > 1 { q.remove(0) } else { q.first().cloned().unwrap_or(Ok(vec![])) }
        }
        fn submit(&self, _f: &Path) -> SubmitResult {
            *self.submitted.borrow_mut() += 1;
            self.submit.clone()
        }
        fn sleep(&self, _d: Duration) {
            *self.sleeps.borrow_mut() += 1;
        }
    }

    fn job(id: u32) -> SpoolJob {
        SpoolJob { id, errors: vec![], status: "Printing".into() }
    }
    fn ok() -> SubmitResult {
        SubmitResult::Submitted { spool_hint: None }
    }
    const CFG: MonitorConfig = MonitorConfig { poll: Duration::ZERO, appear_polls: 3, max_polls: 6 };
    fn go(m: &Mock) -> Result<PrintOutcome, PrintFailure> {
        run(m, "HP", Path::new("x.pdf"), CFG, false)
    }

    #[test]
    fn job_seen_then_gone_is_spooler_completed_not_printed() {
        let m = Mock::new(ok(), vec![Ok(vec![job(1)]), Ok(vec![job(1), job(2)]), Ok(vec![job(1)])]);
        let out = go(&m).unwrap();
        assert_eq!(out.stage, Stage::SpoolerCompleted);
        assert!(!out.detail.to_lowercase().contains("printed successfully"));
    }

    #[test]
    fn job_never_seen_is_only_spooled() {
        let m = Mock::new(ok(), vec![Ok(vec![])]);
        assert_eq!(go(&m).unwrap().stage, Stage::Spooled);
        assert_eq!(*m.sleeps.borrow(), CFG.appear_polls);
    }

    #[test]
    fn job_still_waiting_is_queued_and_says_do_not_resend() {
        let m = Mock::new(ok(), vec![Ok(vec![]), Ok(vec![job(7)])]);
        let out = go(&m).unwrap();
        assert_eq!(out.stage, Stage::Queued);
        assert!(out.detail.contains("do not print it again"));
    }

    #[test]
    fn paper_jam_during_printing_is_uncertain() {
        let jam = SpoolJob { id: 9, errors: vec!["Paper jam".into()], status: "Error".into() };
        let m = Mock::new(ok(), vec![Ok(vec![]), Ok(vec![job(9)]), Ok(vec![jam])]);
        let err = go(&m).unwrap_err();
        assert_eq!(err.kind, FailureKind::Uncertain);
        assert_eq!(err.code, "printer_error");
        assert!(err.message.contains("Paper jam"));
    }

    #[test]
    fn missing_printer_is_definite_and_nothing_is_submitted() {
        let mut m = Mock::new(ok(), vec![Ok(vec![])]);
        m.state = Ok(PrinterState { found: false, ..Default::default() });
        let err = go(&m).unwrap_err();
        assert_eq!((err.kind, err.code.as_str()), (FailureKind::Definite, "printer_not_found"));
        assert_eq!(*m.submitted.borrow(), 0);
    }

    #[test]
    fn offline_printer_is_refused_before_sending() {
        let mut m = Mock::new(ok(), vec![Ok(vec![])]);
        m.state = Ok(PrinterState { found: true, blocking: vec!["offline".into()], warnings: vec![] });
        let err = go(&m).unwrap_err();
        assert_eq!((err.kind, err.code.as_str()), (FailureKind::Definite, "printer_not_ready"));
        assert_eq!(*m.submitted.borrow(), 0);
    }

    #[test]
    fn force_prints_despite_a_reported_problem_and_keeps_it_as_a_warning() {
        let mut m = Mock::new(ok(), vec![Ok(vec![])]);
        m.state = Ok(PrinterState { found: true, blocking: vec!["out of paper".into()], warnings: vec![] });
        let out = run(&m, "HP", Path::new("x.pdf"), CFG, true).unwrap();
        assert_eq!(*m.submitted.borrow(), 1);
        assert!(out.warnings[0].contains("out of paper"));
        // but a missing printer is never forced
        let mut gone = Mock::new(ok(), vec![Ok(vec![])]);
        gone.state = Ok(PrinterState { found: false, ..Default::default() });
        assert!(run(&gone, "HP", Path::new("x.pdf"), CFG, true).is_err());
    }

    #[test]
    fn preflight_error_is_definite() {
        let mut m = Mock::new(ok(), vec![Ok(vec![])]);
        m.state = Err("powershell missing".into());
        assert_eq!(go(&m).unwrap_err().kind, FailureKind::Definite);
    }

    #[test]
    fn timeout_is_uncertain() {
        let m = Mock::new(SubmitResult::TimedOut("helper timed out after 180s".into()), vec![Ok(vec![])]);
        let err = go(&m).unwrap_err();
        assert_eq!((err.kind, err.code.as_str()), (FailureKind::Uncertain, "timeout"));
    }

    #[test]
    fn crash_of_the_helper_after_start_is_uncertain() {
        let m = Mock::new(SubmitResult::FailedAfterStart("SumatraPDF exited with code 1".into()), vec![Ok(vec![])]);
        assert_eq!(go(&m).unwrap_err().kind, FailureKind::Uncertain);
    }

    #[test]
    fn helper_that_cannot_start_is_definite() {
        let m = Mock::new(SubmitResult::RejectedBeforePrinting("SumatraPDF.exe not found".into()), vec![Ok(vec![])]);
        assert_eq!(go(&m).unwrap_err().kind, FailureKind::Definite);
    }

    #[test]
    fn unreadable_queue_still_reports_only_spooled() {
        let m = Mock::new(ok(), vec![Ok(vec![]), Err("access denied".into())]);
        assert_eq!(go(&m).unwrap().stage, Stage::Spooled);
    }

    #[test]
    fn jobs_already_in_the_queue_are_not_mistaken_for_ours() {
        // Job 1 was there before and stays: ours never appears -> Spooled, not Queued.
        let m = Mock::new(ok(), vec![Ok(vec![job(1)])]);
        assert_eq!(go(&m).unwrap().stage, Stage::Spooled);
    }

    #[test]
    fn warnings_are_passed_through() {
        let mut m = Mock::new(ok(), vec![Ok(vec![])]);
        m.state = Ok(PrinterState { found: true, blocking: vec![], warnings: vec!["Low toner".into()] });
        assert_eq!(go(&m).unwrap().warnings, vec!["Low toner".to_string()]);
    }

    #[test]
    fn outcome_serialises_for_the_ui() {
        let f = PrintFailure::uncertain("timeout", "x");
        assert_eq!(serde_json::to_string(&f).unwrap(), r#"{"kind":"uncertain","code":"timeout","message":"x"}"#);
        let o = PrintOutcome { stage: Stage::SpoolerCompleted, detail: "d".into(), warnings: vec![] };
        assert_eq!(serde_json::to_string(&o).unwrap(), r#"{"stage":"spoolerCompleted","detail":"d","warnings":[]}"#);
    }
}
