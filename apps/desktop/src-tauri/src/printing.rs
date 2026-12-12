//! Silent printing backends.
//!
//! * Windows: SumatraPDF (portable) - `-print-to <printer> -print-settings ...`
//!   Prints without opening any window or dialog, needs no PDF reader installed.
//!   Printer state and the print queue are read through WMI (Win32_Printer,
//!   Win32_PrintJob) via PowerShell.
//! * Linux / macOS: CUPS `lp` / `lpstat`, which ship with the OS.
//!
//! The lifecycle (preflight -> submit -> spooler monitoring -> honest outcome)
//! lives in `lifecycle.rs`; this file provides the real [`Backend`]s.
//! Documents are written to a private temp file that is always removed.

use crate::lifecycle::{self, Backend, MonitorConfig, PrintFailure, PrintOutcome, PrinterState, SpoolJob, SubmitResult};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const MAX_PDF_BYTES: usize = 64 * 1024 * 1024;
const PRINT_TIMEOUT: Duration = Duration::from_secs(180);
const LIST_TIMEOUT: Duration = Duration::from_secs(20);
const QUERY_TIMEOUT: Duration = Duration::from_secs(15);
pub const PAPER_SIZES: [&str; 3] = ["A4", "Letter", "Legal"];
/// Temp folder name kept from QR Print (stable, swept on startup).
const TEMP_DIR_NAME: &str = "qrprint-desk";

/// Only one print at a time: lets the lifecycle recognise its own spool job
/// and keeps two SumatraPDF processes from racing for the same printer.
static PRINT_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackendStatus {
    pub ready: bool,
    pub backend: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrinterDiagnostics {
    pub name: String,
    pub found: bool,
    pub is_default: bool,
    /// No blocking problem detected (the printer may still be unplugged: many
    /// drivers can't tell).
    pub ready: bool,
    pub blocking: Vec<String>,
    pub warnings: Vec<String>,
    pub queue_length: usize,
    pub queue_errors: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrintRequest {
    /// Empty string = system default printer.
    pub printer: String,
    pub copies: u32,
    pub color: bool,
    pub duplex: bool,
    pub paper: String,
    pub orientation: String,
    /// Used as the CUPS job title (SumatraPDF has no title option).
    #[cfg_attr(windows, allow(dead_code))]
    pub job_name: String,
    /// Print even if the printer reports a blocking problem (the owner has
    /// checked it). Older desktop builds never send this field.
    #[serde(default)]
    pub force: bool,
    /// Page selection such as "1-3,5" (1-based, inclusive). None = all pages.
    /// Older desktop builds never send this field.
    #[serde(default)]
    pub pages: Option<String>,
}

/// Validates and normalises a page selection ("1-3, 5" -> "1-3,5").
/// Ranges must be ascending; open-ended ranges are not accepted here (the
/// app resolves them against the page count first).
pub fn normalize_page_ranges(spec: &str) -> Result<String, String> {
    let spec = spec.trim();
    if spec.is_empty() || spec.len() > 100 {
        return Err("invalid page range".into());
    }
    let mut ranges: Vec<(u32, u32)> = Vec::new();
    for part in spec.split(',') {
        let part = part.trim();
        let (a, b) = match part.split_once('-') {
            Some((a, b)) => (a.trim(), b.trim()),
            None => (part, part),
        };
        let parse = |s: &str| -> Result<u32, String> {
            if s.is_empty() || s.len() > 5 || !s.bytes().all(|c| c.is_ascii_digit()) {
                return Err("invalid page range".into());
            }
            s.parse::<u32>().map_err(|_| "invalid page range".to_string())
        };
        let (a, b) = (parse(a)?, parse(b)?);
        if a == 0 || b < a || b > 10_000 {
            return Err("invalid page range".into());
        }
        ranges.push((a, b));
        if ranges.len() > 50 {
            return Err("too many page ranges".into());
        }
    }
    ranges.sort_unstable();
    let mut merged: Vec<(u32, u32)> = Vec::new();
    for (a, b) in ranges {
        match merged.last_mut() {
            Some(last) if a <= last.1 + 1 => last.1 = last.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    Ok(merged
        .iter()
        .map(|(a, b)| if a == b { a.to_string() } else { format!("{a}-{b}") })
        .collect::<Vec<_>>()
        .join(","))
}

impl PrintRequest {
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=50).contains(&self.copies) {
            return Err("copies must be between 1 and 50".into());
        }
        if !PAPER_SIZES.contains(&self.paper.as_str()) {
            return Err(format!("unsupported paper size {}", self.paper));
        }
        if self.orientation != "portrait" && self.orientation != "landscape" {
            return Err("orientation must be portrait or landscape".into());
        }
        if self.printer.len() > 256 || self.printer.chars().any(char::is_control) {
            return Err("invalid printer name".into());
        }
        if let Some(p) = &self.pages {
            normalize_page_ranges(p)?;
        }
        Ok(())
    }

    fn landscape(&self) -> bool {
        self.orientation == "landscape"
    }

    /// Normalised page selection, if any (validate() has already checked it).
    fn page_ranges(&self) -> Option<String> {
        self.pages.as_deref().and_then(|p| normalize_page_ranges(p).ok())
    }

    /// A job title safe to hand to the spooler.
    #[cfg_attr(windows, allow(dead_code))]
    fn safe_title(&self) -> String {
        let t: String = self.job_name.chars().filter(|c| !c.is_control()).take(100).collect();
        if t.trim().is_empty() {
            "PrintMonk job".into()
        } else {
            t
        }
    }
}

pub fn is_pdf(bytes: &[u8]) -> bool {
    let window = &bytes[..bytes.len().min(1024)];
    window.windows(5).any(|w| w == b"%PDF-")
}

/// Decodes `%XX` escapes (as produced by JS `encodeURIComponent`).
pub fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

// ---------------------------------------------------------------------------
// Command lines (pure functions, unit tested)
// ---------------------------------------------------------------------------

/// SumatraPDF arguments. See https://www.sumatrapdfreader.org/docs/Command-line-arguments
pub fn sumatra_args(req: &PrintRequest, file: &Path) -> Vec<String> {
    let paper = match req.paper.as_str() {
        "Letter" => "letter",
        "Legal" => "legal",
        _ => "A4",
    };
    let sides = match (req.duplex, req.landscape()) {
        (false, _) => "simplex",
        (true, false) => "duplexlong",
        (true, true) => "duplexshort",
    };
    let mut settings: Vec<String> = req.page_ranges().into_iter().collect();
    settings.extend([
        format!("{}x", req.copies),
        if req.color { "color" } else { "monochrome" }.to_string(),
        sides.to_string(),
        format!("paper={paper}"),
        req.orientation.clone(),
        "fit".to_string(),
    ]);
    let settings = settings.join(",");

    let mut args = Vec::new();
    if req.printer.trim().is_empty() {
        args.push("-print-to-default".to_string());
    } else {
        args.push("-print-to".to_string());
        args.push(req.printer.clone());
    }
    args.extend([
        "-print-settings".to_string(),
        settings,
        "-silent".to_string(),
        "-exit-when-done".to_string(),
        file.to_string_lossy().into_owned(),
    ]);
    args
}

/// CUPS `lp` arguments.
#[cfg_attr(windows, allow(dead_code))]
pub fn lp_args(req: &PrintRequest, file: &Path) -> Vec<String> {
    let mut args = Vec::new();
    if !req.printer.trim().is_empty() {
        args.push("-d".to_string());
        args.push(req.printer.clone());
    }
    let sides = match (req.duplex, req.landscape()) {
        (false, _) => "one-sided",
        (true, false) => "two-sided-long-edge",
        (true, true) => "two-sided-short-edge",
    };
    args.extend([
        "-n".to_string(),
        req.copies.to_string(),
        "-t".to_string(),
        req.safe_title(),
        "-o".to_string(),
        format!("media={}", req.paper),
        "-o".to_string(),
        format!("sides={sides}"),
        "-o".to_string(),
        format!("print-color-mode={}", if req.color { "color" } else { "monochrome" }),
        "-o".to_string(),
        "fit-to-page".to_string(),
    ]);
    if req.landscape() {
        args.push("-o".to_string());
        args.push("landscape".to_string());
    }
    if let Some(r) = req.page_ranges() {
        args.push("-P".to_string());
        args.push(r);
    }
    args.push("--".to_string());
    args.push(file.to_string_lossy().into_owned());
    args
}

// ---------------------------------------------------------------------------
// Parsers (pure, unit tested)
// ---------------------------------------------------------------------------

/// Parses `Get-CimInstance Win32_Printer | Select Name,Default | ConvertTo-Json`,
/// which is an object for one printer and an array for several.
pub fn parse_windows_printers(json: &str) -> Result<Vec<PrinterInfo>, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "PascalCase")]
    struct Row {
        name: String,
        #[serde(default)]
        default: Option<bool>,
    }
    Ok(json_rows::<Row>(json)?
        .into_iter()
        .map(|r| PrinterInfo { name: r.name, is_default: r.default.unwrap_or(false) })
        .collect())
}

fn json_rows<T: for<'de> Deserialize<'de>>(json: &str) -> Result<Vec<T>, String> {
    let trimmed = json.trim().trim_start_matches('\u{feff}');
    if trimmed.is_empty() {
        return Ok(vec![]);
    }
    if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).map_err(|e| e.to_string())
    } else {
        Ok(vec![serde_json::from_str(trimmed).map_err(|e| e.to_string())?])
    }
}

/// Win32_Printer for one printer -> preflight state.
/// PrinterStatus: 7 = offline. DetectedErrorState: 3 low paper, 4 no paper,
/// 5 low toner, 6 no toner, 7 door open, 8 jammed, 9 offline, 10 service
/// requested, 11 output bin full. Many drivers report "unknown" (0/1/2):
/// that is not treated as a problem.
pub fn parse_win_printer_state(json: &str) -> Result<PrinterState, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "PascalCase")]
    struct Row {
        #[serde(default)]
        work_offline: Option<bool>,
        #[serde(default)]
        printer_status: Option<u32>,
        #[serde(default)]
        detected_error_state: Option<u32>,
    }
    let rows = json_rows::<Row>(json)?;
    let Some(r) = rows.into_iter().next() else {
        return Ok(PrinterState { found: false, ..Default::default() });
    };
    let mut s = PrinterState { found: true, ..Default::default() };
    if r.work_offline == Some(true) {
        s.blocking.push("set to \"Use printer offline\" in Windows".into());
    }
    if r.printer_status == Some(7) {
        s.blocking.push("offline".into());
    }
    match r.detected_error_state {
        Some(4) => s.blocking.push("out of paper".into()),
        Some(6) => s.blocking.push("out of toner or ink".into()),
        Some(7) => s.blocking.push("door open".into()),
        Some(8) => s.blocking.push("paper jam".into()),
        Some(9) if !s.blocking.iter().any(|b| b == "offline") => s.blocking.push("offline".into()),
        Some(3) => s.warnings.push("Low paper".into()),
        Some(5) => s.warnings.push("Low toner or ink".into()),
        Some(10) => s.warnings.push("Service requested".into()),
        Some(11) => s.warnings.push("Output tray full".into()),
        _ => {}
    }
    Ok(s)
}

/// Win32_PrintJob rows -> spool jobs. StatusMask bits: 1 paused, 2 error,
/// 4 deleting, 8 spooling, 16 printing, 32 offline, 64 paper out, 128 printed,
/// 512 blocked, 1024 user intervention required.
pub fn parse_win_jobs(json: &str) -> Result<Vec<SpoolJob>, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "PascalCase")]
    struct Row {
        job_id: u32,
        #[serde(default)]
        status_mask: Option<u32>,
        #[serde(default)]
        job_status: Option<String>,
    }
    Ok(json_rows::<Row>(json)?
        .into_iter()
        .map(|r| {
            let m = r.status_mask.unwrap_or(0);
            let mut errors = Vec::new();
            if m & 64 != 0 {
                errors.push("out of paper".to_string());
            }
            if m & 32 != 0 {
                errors.push("printer offline".to_string());
            }
            if m & 1024 != 0 {
                errors.push("needs attention at the printer".to_string());
            }
            if m & 512 != 0 {
                errors.push("blocked".to_string());
            }
            if m & 2 != 0 && errors.is_empty() {
                errors.push("printer error".to_string());
            }
            let status = r.job_status.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| {
                if m & 1 != 0 {
                    "Paused".into()
                } else if m & 16 != 0 {
                    "Printing".into()
                } else if m & 8 != 0 {
                    "Spooling".into()
                } else {
                    "Waiting".into()
                }
            });
            SpoolJob { id: r.job_id, errors, status }
        })
        .collect())
}

/// Parses `lpstat -e` (one queue per line) and `lpstat -d`.
#[cfg_attr(windows, allow(dead_code))]
pub fn parse_lpstat(queues: &str, default_line: &str) -> Vec<PrinterInfo> {
    let default = default_line
        .rsplit(':')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !default_line.contains("no system default"))
        .unwrap_or("");
    queues
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(|name| PrinterInfo { name: name.to_string(), is_default: name == default })
        .collect()
}

/// `lpstat -p NAME` -> preflight state.
#[cfg_attr(windows, allow(dead_code))]
pub fn parse_lpstat_p(output: &str, exit_ok: bool) -> PrinterState {
    if !exit_ok || output.trim().is_empty() || output.contains("Invalid destination") {
        return PrinterState { found: false, ..Default::default() };
    }
    let mut s = PrinterState { found: true, ..Default::default() };
    if output.contains("disabled") {
        s.blocking.push("disabled in CUPS".into());
    }
    s
}

/// `lpstat -o NAME` lines like `Office-42 user 1024 date` -> job ids.
#[cfg_attr(windows, allow(dead_code))]
pub fn parse_lpstat_o(output: &str) -> Vec<SpoolJob> {
    output
        .lines()
        .filter_map(|l| l.split_whitespace().next())
        .filter_map(|id| id.rsplit('-').next()?.parse::<u32>().ok())
        .map(|id| SpoolJob { id, errors: vec![], status: "Waiting".into() })
        .collect()
}

/// `lp` prints `request id is Office-42 (1 file(s))`.
#[cfg_attr(windows, allow(dead_code))]
pub fn parse_lp_request_id(stdout: &str) -> Option<String> {
    let rest = stdout.split("request id is ").nth(1)?;
    rest.split_whitespace().next().map(str::to_string)
}

// ---------------------------------------------------------------------------
// Process helpers
// ---------------------------------------------------------------------------

fn command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

#[derive(Debug)]
enum HelperError {
    /// Could not start the program at all.
    Spawn(String),
    /// Killed after the timeout.
    Timeout(String),
    Wait(String),
}

impl std::fmt::Display for HelperError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            HelperError::Spawn(m) | HelperError::Timeout(m) | HelperError::Wait(m) => f.write_str(m),
        }
    }
}

/// Runs a program, killing it if it exceeds `timeout`. Output pipes are
/// drained on threads so a chatty helper can never block on a full pipe.
fn run_helper(mut cmd: Command, timeout: Duration) -> Result<std::process::Output, HelperError> {
    use std::io::Read;
    use std::process::Stdio;
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| HelperError::Spawn(format!("could not start printer helper: {e}")))?;
    let mut out_pipe = child.stdout.take();
    let mut err_pipe = child.stderr.take();
    let out_t = std::thread::spawn(move || {
        let mut b = Vec::new();
        if let Some(p) = out_pipe.as_mut() {
            let _ = p.read_to_end(&mut b);
        }
        b
    });
    let err_t = std::thread::spawn(move || {
        let mut b = Vec::new();
        if let Some(p) = err_pipe.as_mut() {
            let _ = p.read_to_end(&mut b);
        }
        b
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if start.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(HelperError::Timeout(format!("printer helper timed out after {}s", timeout.as_secs())));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(HelperError::Wait(e.to_string())),
        }
    };
    Ok(std::process::Output { status, stdout: out_t.join().unwrap_or_default(), stderr: err_t.join().unwrap_or_default() })
}

fn run_with_timeout(cmd: Command, timeout: Duration) -> Result<std::process::Output, String> {
    run_helper(cmd, timeout).map_err(|e| e.to_string())
}

fn temp_dir() -> PathBuf {
    std::env::temp_dir().join(TEMP_DIR_NAME)
}

/// Temp file that deletes itself.
struct TempPdf(PathBuf);

/// Unpredictable file-name component (std's per-process random SipHash keys).
fn random_suffix() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos());
    h.finish()
}

impl TempPdf {
    fn write(bytes: &[u8]) -> Result<Self, String> {
        Self::write_in(&temp_dir(), bytes)
    }

    /// Writes into the per-user temp folder. `create_new` never opens an
    /// existing file or link planted at that path, and the name cannot be
    /// predicted; on any write error the partial file is removed.
    fn write_in(dir: &Path, bytes: &[u8]) -> Result<Self, String> {
        use std::io::Write;
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        for _ in 0..5 {
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = dir.join(format!("job-{}-{n}-{:016x}.pdf", std::process::id(), random_suffix()));
            match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(mut f) => {
                    let guard = TempPdf(path);
                    f.write_all(bytes).and_then(|_| f.sync_all()).map_err(|e| format!("could not write temp file: {e}"))?;
                    return Ok(guard);
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("could not create temp file: {e}")),
            }
        }
        Err("could not create a unique temp file".into())
    }
}

impl Drop for TempPdf {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Removes job files older than `max_age` from `dir`. Returns how many.
pub fn sweep_dir(dir: &Path, max_age: Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let cutoff = SystemTime::now().checked_sub(max_age).unwrap_or(UNIX_EPOCH);
    let mut removed = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        // Only plain files we created: never follow or delete through links.
        if !entry.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let is_job = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
            && path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("job-"));
        if !is_job {
            continue;
        }
        let old = entry.metadata().and_then(|m| m.modified()).map(|t| t <= cutoff).unwrap_or(false);
        if old && std::fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// On startup nothing can be printing yet, so every leftover job file
/// (from a crash or power cut) is removed.
pub fn cleanup_temp_on_startup() -> usize {
    sweep_dir(&temp_dir(), Duration::ZERO)
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/// Prints a PDF and reports honestly how far it got (see `lifecycle.rs`).
pub fn print_pdf(bytes: &[u8], req: &PrintRequest) -> Result<PrintOutcome, PrintFailure> {
    req.validate().map_err(|e| PrintFailure::definite("invalid_request", e))?;
    if bytes.len() > MAX_PDF_BYTES {
        return Err(PrintFailure::definite("too_large", "document is too large"));
    }
    if !is_pdf(bytes) {
        return Err(PrintFailure::definite("not_pdf", "document is not a PDF"));
    }
    let _guard = PRINT_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    sweep_dir(&temp_dir(), Duration::from_secs(600));
    let printer = resolve_printer(&req.printer)?;
    let file = TempPdf::write(bytes).map_err(|e| PrintFailure::definite("temp_file", e))?;
    let mut resolved = req.clone();
    resolved.printer = printer.clone();
    let backend = platform::RealBackend { req: resolved };
    lifecycle::run(&backend, &printer, &file.0, MonitorConfig::default(), req.force)
}

/// The printer name to use: the requested one, or the system default.
fn resolve_printer(requested: &str) -> Result<String, PrintFailure> {
    if !requested.trim().is_empty() {
        return Ok(requested.to_string());
    }
    let list = list_printers().map_err(|e| PrintFailure::definite("printers_unavailable", format!("Could not list printers: {e}")))?;
    list.into_iter()
        .find(|p| p.is_default)
        .map(|p| p.name)
        .ok_or_else(|| PrintFailure::definite("no_default_printer", "No default printer is set. Choose a printer in Settings."))
}

pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    let mut list = platform::list_printers()?;
    list.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
    Ok(list)
}

pub fn backend_status() -> BackendStatus {
    platform::backend_status()
}

/// Printer status for the Settings panel (no printing involved).
pub fn diagnostics(requested: &str) -> Result<PrinterDiagnostics, String> {
    let list = list_printers()?;
    let name = if requested.trim().is_empty() {
        match list.iter().find(|p| p.is_default) {
            Some(p) => p.name.clone(),
            None => {
                return Ok(PrinterDiagnostics {
                    name: String::new(),
                    found: false,
                    is_default: false,
                    ready: false,
                    blocking: vec!["no default printer set".into()],
                    warnings: vec![],
                    queue_length: 0,
                    queue_errors: vec![],
                })
            }
        }
    } else {
        requested.to_string()
    };
    let backend = platform::RealBackend {
        req: PrintRequest {
            printer: name.clone(),
            copies: 1,
            color: false,
            duplex: false,
            paper: "A4".into(),
            orientation: "portrait".into(),
            job_name: String::new(),
            pages: None,
            force: false,
        },
    };
    let state = backend.preflight(&name)?;
    let queue = if state.found { backend.queue(&name).unwrap_or_default() } else { vec![] };
    let mut queue_errors: Vec<String> = queue.iter().flat_map(|j| j.errors.clone()).collect();
    queue_errors.sort();
    queue_errors.dedup();
    Ok(PrinterDiagnostics {
        is_default: list.iter().any(|p| p.name == name && p.is_default),
        ready: state.found && state.blocking.is_empty() && queue_errors.is_empty(),
        name,
        found: state.found,
        blocking: state.blocking,
        warnings: state.warnings,
        queue_length: queue.len(),
        queue_errors,
    })
}

#[cfg(windows)]
mod platform {
    use super::*;

    /// Runs a PowerShell snippet; the printer name travels in an environment
    /// variable, never inside the script text (no quoting/injection issues).
    fn ps(script: &str, printer: &str, timeout: Duration) -> Result<String, String> {
        let mut cmd = command(Path::new("powershell.exe"));
        cmd.env("PM_PRINTER", printer);
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!("[Console]::OutputEncoding=[Text.Encoding]::UTF8; {script}"),
        ]);
        let out = run_with_timeout(cmd, timeout)?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    }

    pub struct RealBackend {
        pub req: PrintRequest,
    }

    impl Backend for RealBackend {
        fn preflight(&self, printer: &str) -> Result<PrinterState, String> {
            let json = ps(
                "Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $env:PM_PRINTER } | Select-Object WorkOffline,PrinterStatus,DetectedErrorState | ConvertTo-Json -Compress",
                printer,
                QUERY_TIMEOUT,
            )?;
            parse_win_printer_state(&json)
        }

        fn queue(&self, printer: &str) -> Result<Vec<SpoolJob>, String> {
            // Win32_PrintJob.Name is "<printer>, <job id>"; printer names may contain commas.
            let json = ps(
                "Get-CimInstance Win32_PrintJob | Where-Object { $_.Name.Substring(0, $_.Name.LastIndexOf(',')) -eq $env:PM_PRINTER } | Select-Object JobId,StatusMask,JobStatus | ConvertTo-Json -Compress",
                printer,
                QUERY_TIMEOUT,
            )?;
            parse_win_jobs(&json)
        }

        fn submit(&self, file: &Path) -> SubmitResult {
            let Some(exe) = find_sumatra() else {
                return SubmitResult::RejectedBeforePrinting(backend_status().detail);
            };
            let mut cmd = command(&exe);
            cmd.args(sumatra_args(&self.req, file));
            match run_helper(cmd, PRINT_TIMEOUT) {
                Err(HelperError::Spawn(m)) => SubmitResult::RejectedBeforePrinting(m),
                Err(HelperError::Timeout(m)) => SubmitResult::TimedOut(m),
                Err(HelperError::Wait(m)) => SubmitResult::FailedAfterStart(m),
                Ok(out) if out.status.success() => SubmitResult::Submitted { spool_hint: None },
                Ok(out) => {
                    let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    SubmitResult::FailedAfterStart(if msg.is_empty() {
                        format!("SumatraPDF stopped with exit code {:?}", out.status.code())
                    } else {
                        msg
                    })
                }
            }
        }

        fn sleep(&self, d: Duration) {
            std::thread::sleep(d)
        }
    }

    /// Where SumatraPDF is looked for, in order.
    pub fn sumatra_candidates() -> Vec<PathBuf> {
        let mut c = Vec::new();
        // PRINTMONK_SUMATRA, or the pre-rebrand QRPRINT_SUMATRA (still honoured).
        for var in ["PRINTMONK_SUMATRA", "QRPRINT_SUMATRA"] {
            if let Ok(p) = std::env::var(var) {
                c.push(PathBuf::from(p));
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                // Bundled by the Windows installer (tauri.windows.conf.json).
                c.push(dir.join("sumatra").join("SumatraPDF.exe"));
                c.push(dir.join("SumatraPDF.exe"));
                c.push(dir.join("resources").join("SumatraPDF.exe"));
            }
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            c.push(PathBuf::from(local).join("SumatraPDF").join("SumatraPDF.exe"));
        }
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Ok(pf) = std::env::var(var) {
                c.push(PathBuf::from(pf).join("SumatraPDF").join("SumatraPDF.exe"));
            }
        }
        c
    }

    fn find_sumatra() -> Option<PathBuf> {
        sumatra_candidates().into_iter().find(|p| p.is_file())
    }

    pub fn backend_status() -> BackendStatus {
        match find_sumatra() {
            Some(p) => BackendStatus { ready: true, backend: "SumatraPDF".into(), detail: p.display().to_string() },
            None => BackendStatus {
                ready: false,
                backend: "SumatraPDF".into(),
                detail: "SumatraPDF.exe not found. Install SumatraPDF, or place SumatraPDF.exe next to this app, or set PRINTMONK_SUMATRA.".into(),
            },
        }
    }

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let json = ps("Get-CimInstance Win32_Printer | Select-Object Name,Default | ConvertTo-Json -Compress", "", LIST_TIMEOUT)?;
        parse_windows_printers(&json)
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;

    pub struct RealBackend {
        pub req: PrintRequest,
    }

    fn run(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
        let mut c = command(Path::new(program));
        c.args(args);
        run_with_timeout(c, QUERY_TIMEOUT)
    }

    impl Backend for RealBackend {
        fn preflight(&self, printer: &str) -> Result<PrinterState, String> {
            let out = run("lpstat", &["-p", printer])?;
            Ok(parse_lpstat_p(&String::from_utf8_lossy(&out.stdout), out.status.success()))
        }

        fn queue(&self, printer: &str) -> Result<Vec<SpoolJob>, String> {
            let out = run("lpstat", &["-o", printer])?;
            Ok(parse_lpstat_o(&String::from_utf8_lossy(&out.stdout)))
        }

        fn submit(&self, file: &Path) -> SubmitResult {
            let mut cmd = command(Path::new("lp"));
            cmd.args(lp_args(&self.req, file));
            match run_helper(cmd, PRINT_TIMEOUT) {
                Err(HelperError::Spawn(m)) => SubmitResult::RejectedBeforePrinting(m),
                Err(HelperError::Timeout(m)) => SubmitResult::TimedOut(m),
                Err(HelperError::Wait(m)) => SubmitResult::FailedAfterStart(m),
                // lp only queues the job; a non-zero exit means it was not accepted.
                Ok(out) if !out.status.success() => {
                    SubmitResult::RejectedBeforePrinting(String::from_utf8_lossy(&out.stderr).trim().to_string())
                }
                Ok(out) => SubmitResult::Submitted { spool_hint: parse_lp_request_id(&String::from_utf8_lossy(&out.stdout)) },
            }
        }

        fn sleep(&self, d: Duration) {
            std::thread::sleep(d)
        }
    }

    pub fn backend_status() -> BackendStatus {
        let ok = Command::new("lp").arg("-h").output().is_ok();
        BackendStatus {
            ready: ok,
            backend: "CUPS lp".into(),
            detail: if ok { "lp found".into() } else { "CUPS `lp` command not found".into() },
        }
    }

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let queues = run("lpstat", &["-e"])?;
        let default = run("lpstat", &["-d"])?;
        Ok(parse_lpstat(&String::from_utf8_lossy(&queues.stdout), &String::from_utf8_lossy(&default.stdout)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lifecycle::FailureKind;

    fn req() -> PrintRequest {
        PrintRequest {
            printer: "HP LaserJet".into(),
            copies: 2,
            color: false,
            duplex: true,
            paper: "A4".into(),
            orientation: "portrait".into(),
            job_name: "Ravi - notes.pdf".into(),
            force: false,
            pages: None,
        }
    }

    /// REAL PRINTER. Never runs by default (ignored). Prints a file through the
    /// full pipeline (preflight, SumatraPDF, spooler monitoring) and prints
    /// the outcome as JSON. Configure with environment variables:
    ///   PM_HW_PDF (required), PM_HW_PRINTER ("" = default), PM_HW_COPIES,
    ///   PM_HW_COLOR (0/1), PM_HW_DUPLEX (0/1), PM_HW_PAPER, PM_HW_ORIENTATION,
    ///   PM_HW_PAGES, PM_HW_DIAG_ONLY=1 (diagnostics only, no paper);
    ///   PRINTMONK_SUMATRA to pick the SumatraPDF build.
    /// Run: cargo test hardware_print -- --ignored --nocapture
    #[test]
    #[ignore]
    fn hardware_print() {
        let env = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.to_string());
        let printer = env("PM_HW_PRINTER", "");
        let diag = diagnostics(&printer);
        println!("DIAGNOSTICS {}", serde_json::to_string(&diag.as_ref().map_err(|e| e.clone())).unwrap());
        if env("PM_HW_DIAG_ONLY", "0") == "1" {
            return;
        }
        let bytes = std::fs::read(env("PM_HW_PDF", "")).expect("PM_HW_PDF must point to a PDF");
        let req = PrintRequest {
            printer,
            copies: env("PM_HW_COPIES", "1").parse().unwrap(),
            color: env("PM_HW_COLOR", "0") == "1",
            duplex: env("PM_HW_DUPLEX", "0") == "1",
            paper: env("PM_HW_PAPER", "A4"),
            orientation: env("PM_HW_ORIENTATION", "portrait"),
            job_name: "PrintMonk hardware test".into(),
            force: false,
            pages: std::env::var("PM_HW_PAGES").ok(),
        };
        let started = std::time::Instant::now();
        let result = print_pdf(&bytes, &req);
        println!("ELAPSED_MS {}", started.elapsed().as_millis());
        match result {
            Ok(o) => println!("OUTCOME {}", serde_json::to_string(&o).unwrap()),
            Err(f) => println!("FAILURE {}", serde_json::to_string(&f).unwrap()),
        }
    }

    #[test]
    fn page_ranges_are_validated_and_normalised() {
        assert_eq!(normalize_page_ranges("1-3, 5").unwrap(), "1-3,5");
        assert_eq!(normalize_page_ranges("5,1-3,2-4,6").unwrap(), "1-6");
        assert_eq!(normalize_page_ranges(" 7 ").unwrap(), "7");
        for bad in ["", "0", "3-1", "1-", "-2", "a", "1;2", "1-3,x", "99999", "1--2", &"1,".repeat(60)] {
            assert!(normalize_page_ranges(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn page_ranges_reach_sumatra_and_cups() {
        let mut r = req();
        r.pages = Some("5, 1-3".into());
        assert!(r.validate().is_ok());
        assert_eq!(sumatra_args(&r, Path::new("a.pdf"))[3], "1-3,5,2x,monochrome,duplexlong,paper=A4,portrait,fit");
        let lp = lp_args(&r, Path::new("/tmp/a.pdf")).join(" ");
        assert!(lp.contains("-P 1-3,5 -- /tmp/a.pdf"));
        r.pages = Some("2-x".into());
        assert!(r.validate().is_err());
    }

    #[test]
    fn requests_without_pages_still_parse() {
        let r: PrintRequest = serde_json::from_str(
            r#"{"printer":"","copies":1,"color":false,"duplex":false,"paper":"A4","orientation":"portrait","jobName":"x"}"#,
        )
        .unwrap();
        assert!(r.pages.is_none());
    }

    #[test]
    fn sumatra_targets_named_printer_with_settings() {
        let args = sumatra_args(&req(), Path::new("C:\\t\\a.pdf"));
        assert_eq!(args[0], "-print-to");
        assert_eq!(args[1], "HP LaserJet");
        assert_eq!(args[2], "-print-settings");
        assert_eq!(args[3], "2x,monochrome,duplexlong,paper=A4,portrait,fit");
        assert_eq!(&args[4..6], ["-silent", "-exit-when-done"]);
        assert_eq!(args.last().unwrap(), "C:\\t\\a.pdf");
    }

    #[test]
    fn sumatra_uses_default_printer_and_short_edge_for_landscape() {
        let mut r = req();
        r.printer = "  ".into();
        r.orientation = "landscape".into();
        r.color = true;
        r.paper = "Legal".into();
        let args = sumatra_args(&r, Path::new("a.pdf"));
        assert_eq!(args[0], "-print-to-default");
        assert_eq!(args[2], "2x,color,duplexshort,paper=legal,landscape,fit");
    }

    #[test]
    fn lp_arguments_cover_every_option() {
        let mut r = req();
        r.orientation = "landscape".into();
        let args = lp_args(&r, Path::new("/tmp/a.pdf"));
        let joined = args.join(" ");
        assert!(joined.starts_with("-d HP LaserJet -n 2 -t Ravi - notes.pdf"));
        assert!(joined.contains("-o media=A4"));
        assert!(joined.contains("-o sides=two-sided-short-edge"));
        assert!(joined.contains("-o print-color-mode=monochrome"));
        assert!(joined.contains("-o landscape"));
        assert!(joined.ends_with("-- /tmp/a.pdf"));
    }

    #[test]
    fn validation_rejects_bad_values() {
        let mut r = req();
        r.copies = 0;
        assert!(r.validate().is_err());
        let mut r = req();
        r.paper = "A0".into();
        assert!(r.validate().is_err());
        let mut r = req();
        r.printer = "evil\nprinter".into();
        assert!(r.validate().is_err());
        assert!(req().validate().is_ok());
    }

    #[test]
    fn pdf_magic_is_detected() {
        assert!(is_pdf(b"%PDF-1.7\n..."));
        assert!(is_pdf(b"\xef\xbb\xbf  %PDF-1.4"));
        assert!(!is_pdf(b"MZ\x90\x00 not a pdf"));
        assert!(!is_pdf(b""));
    }

    #[test]
    fn print_rejects_non_pdf_before_touching_disk_or_printer() {
        let err = print_pdf(b"hello", &req()).unwrap_err();
        assert_eq!((err.kind, err.code.as_str()), (FailureKind::Definite, "not_pdf"));
    }

    #[test]
    fn invalid_request_is_definite() {
        let mut r = req();
        r.copies = 99;
        assert_eq!(print_pdf(b"%PDF-1.7", &r).unwrap_err().code, "invalid_request");
    }

    #[test]
    fn windows_printer_json_single_and_many() {
        let one = parse_windows_printers(r#"{"Name":"HP","Default":true}"#).unwrap();
        assert_eq!(one, vec![PrinterInfo { name: "HP".into(), is_default: true }]);
        let many = parse_windows_printers(r#"[{"Name":"A","Default":false},{"Name":"B","Default":null}]"#).unwrap();
        assert_eq!(many.len(), 2);
        assert!(!many[1].is_default);
        assert!(parse_windows_printers("").unwrap().is_empty());
        assert_eq!(parse_windows_printers("\u{feff}{\"Name\":\"X\"}").unwrap().len(), 1);
    }

    #[test]
    fn printer_state_detects_blocking_problems_and_warnings() {
        assert!(!parse_win_printer_state("").unwrap().found);
        let ok = parse_win_printer_state(r#"{"WorkOffline":false,"PrinterStatus":3,"DetectedErrorState":2}"#).unwrap();
        assert!(ok.found && ok.blocking.is_empty() && ok.warnings.is_empty());
        let off = parse_win_printer_state(r#"{"WorkOffline":true,"PrinterStatus":7,"DetectedErrorState":9}"#).unwrap();
        assert_eq!(off.blocking.len(), 2); // "use offline" + "offline" (not duplicated)
        let jam = parse_win_printer_state(r#"{"WorkOffline":false,"PrinterStatus":2,"DetectedErrorState":8}"#).unwrap();
        assert_eq!(jam.blocking, vec!["paper jam".to_string()]);
        let low = parse_win_printer_state(r#"{"DetectedErrorState":3}"#).unwrap();
        assert!(low.blocking.is_empty());
        assert_eq!(low.warnings, vec!["Low paper".to_string()]);
        // unknown status from a basic driver is not a problem
        let unknown = parse_win_printer_state(r#"{"PrinterStatus":2,"DetectedErrorState":0}"#).unwrap();
        assert!(unknown.blocking.is_empty() && unknown.warnings.is_empty());
    }

    #[test]
    fn print_jobs_decode_status_mask() {
        let jobs = parse_win_jobs(
            r#"[{"JobId":5,"StatusMask":64,"JobStatus":""},{"JobId":6,"StatusMask":1},{"JobId":7,"StatusMask":16,"JobStatus":"Printing"},{"JobId":8,"StatusMask":1026}]"#,
        )
        .unwrap();
        assert_eq!(jobs[0].errors, vec!["out of paper".to_string()]);
        assert!(jobs[1].errors.is_empty());
        assert_eq!(jobs[1].status, "Paused");
        assert_eq!(jobs[2].status, "Printing");
        assert_eq!(jobs[3].errors, vec!["needs attention at the printer".to_string()]);
        assert_eq!(parse_win_jobs(r#"{"JobId":9,"StatusMask":2}"#).unwrap()[0].errors, vec!["printer error".to_string()]);
        assert!(parse_win_jobs("").unwrap().is_empty());
    }

    #[test]
    fn lpstat_output_is_parsed() {
        let list = parse_lpstat("Office\nLabel\n", "system default destination: Office\n");
        assert_eq!(list[0], PrinterInfo { name: "Office".into(), is_default: true });
        assert!(!list[1].is_default);
        let none = parse_lpstat("Office\n", "no system default destination");
        assert!(!none[0].is_default);
    }

    #[test]
    fn cups_preflight_queue_and_request_id() {
        assert!(!parse_lpstat_p("", false).found);
        assert!(parse_lpstat_p("printer Office is idle.  enabled since Mon", true).blocking.is_empty());
        assert_eq!(parse_lpstat_p("printer Office disabled since Mon -", true).blocking.len(), 1);
        let q = parse_lpstat_o("Office-41 ravi 1024 Mon\nOffice-42 ravi 2048 Mon\n");
        assert_eq!(q.iter().map(|j| j.id).collect::<Vec<_>>(), vec![41, 42]);
        assert_eq!(parse_lp_request_id("request id is Office-42 (1 file(s))\n").as_deref(), Some("Office-42"));
        assert_eq!(parse_lp_request_id("nothing"), None);
    }

    #[test]
    fn temp_sweep_removes_only_old_job_files() {
        let dir = std::env::temp_dir().join(format!("pm-sweep-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let job = dir.join("job-1-2-3.pdf");
        let other = dir.join("keep.txt");
        std::fs::write(&job, b"%PDF").unwrap();
        std::fs::write(&other, b"x").unwrap();
        assert_eq!(sweep_dir(&dir, Duration::from_secs(3600)), 0); // too new
        assert!(job.exists());
        assert_eq!(sweep_dir(&dir, Duration::ZERO), 1); // startup sweep
        assert!(!job.exists());
        assert!(other.exists()); // never touches other files
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn temp_file_is_deleted_when_dropped() {
        let p = {
            let t = TempPdf::write(b"%PDF-1.7").unwrap();
            assert!(t.0.exists());
            t.0.clone()
        };
        assert!(!p.exists());
    }

    #[test]
    fn temp_files_get_unique_unpredictable_names_and_never_reuse_a_path() {
        let dir = std::env::temp_dir().join(format!("pm-unique-test-{}", std::process::id()));
        let a = TempPdf::write_in(&dir, b"%PDF-a").unwrap();
        let b = TempPdf::write_in(&dir, b"%PDF-b").unwrap();
        assert_ne!(a.0, b.0);
        let name = a.0.file_name().unwrap().to_str().unwrap().to_string();
        assert!(name.starts_with("job-") && name.ends_with(".pdf"));
        // A planted file is never opened or overwritten (create_new).
        let planted = dir.join("job-planted.pdf");
        std::fs::write(&planted, b"attacker").unwrap();
        assert!(std::fs::OpenOptions::new().write(true).create_new(true).open(&planted).is_err());
        assert_eq!(std::fs::read(&planted).unwrap(), b"attacker");
        drop((a, b));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sweep_skips_directories_named_like_jobs() {
        let dir = std::env::temp_dir().join(format!("pm-sweep-dir-test-{}", std::process::id()));
        let fake = dir.join("job-dir.pdf");
        std::fs::create_dir_all(fake.join("inner")).unwrap();
        std::fs::write(fake.join("inner").join("keep.txt"), b"x").unwrap();
        assert_eq!(sweep_dir(&dir, Duration::ZERO), 0);
        assert!(fake.join("inner").join("keep.txt").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn helper_errors_are_classified() {
        let missing = run_helper(Command::new("definitely-not-a-real-program-pm"), Duration::from_secs(5));
        assert!(matches!(missing, Err(HelperError::Spawn(_))));
    }

    #[test]
    fn percent_decoding_matches_encode_uri_component() {
        assert_eq!(percent_decode("%7B%22a%22%3A%22%E0%A4%B9%22%7D").unwrap(), "{\"a\":\"ह\"}");
        assert_eq!(percent_decode("plain").unwrap(), "plain");
        assert!(percent_decode("%zz").is_none());
        assert_eq!(percent_decode("100%").unwrap(), "100%");
    }

    #[test]
    fn print_request_rejects_unknown_fields_and_accepts_old_clients() {
        let bad = r#"{"printer":"","copies":1,"color":false,"duplex":false,"paper":"A4","orientation":"portrait","jobName":"x","path":"C:\\Windows"}"#;
        assert!(serde_json::from_str::<PrintRequest>(bad).is_err());
        // v0.2 clients do not send `force`
        let old = r#"{"printer":"","copies":1,"color":false,"duplex":false,"paper":"A4","orientation":"portrait","jobName":"x"}"#;
        assert!(!serde_json::from_str::<PrintRequest>(old).unwrap().force);
    }
}
