//! Silent printing backends.
//!
//! * Windows: SumatraPDF (portable) - `-print-to <printer> -print-settings ...`
//!   Prints without opening any window or dialog, needs no PDF reader installed.
//! * Linux / macOS: CUPS `lp`, which ships with the OS.
//!
//! The documents are written to a private temp file that is always removed,
//! even when printing fails.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const MAX_PDF_BYTES: usize = 64 * 1024 * 1024;
const PRINT_TIMEOUT: Duration = Duration::from_secs(180);
const LIST_TIMEOUT: Duration = Duration::from_secs(20);
pub const PAPER_SIZES: [&str; 3] = ["A4", "Letter", "Legal"];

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
        Ok(())
    }

    fn landscape(&self) -> bool {
        self.orientation == "landscape"
    }

    /// A job title safe to hand to the spooler.
    #[cfg_attr(windows, allow(dead_code))]
    fn safe_title(&self) -> String {
        let t: String = self
            .job_name
            .chars()
            .filter(|c| !c.is_control())
            .take(100)
            .collect();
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
    let settings = [
        format!("{}x", req.copies),
        if req.color { "color" } else { "monochrome" }.to_string(),
        sides.to_string(),
        format!("paper={paper}"),
        req.orientation.clone(),
        "fit".to_string(),
    ]
    .join(",");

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
        format!(
            "print-color-mode={}",
            if req.color { "color" } else { "monochrome" }
        ),
        "-o".to_string(),
        "fit-to-page".to_string(),
    ]);
    if req.landscape() {
        args.push("-o".to_string());
        args.push("landscape".to_string());
    }
    args.push("--".to_string());
    args.push(file.to_string_lossy().into_owned());
    args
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

/// Runs a program, killing it if it exceeds `timeout`.
fn run_with_timeout(mut cmd: Command, timeout: Duration) -> Result<std::process::Output, String> {
    use std::process::Stdio;
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("could not start printer helper: {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return child.wait_with_output().map_err(|e| e.to_string()),
            Ok(None) if start.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("printer helper timed out after {}s", timeout.as_secs()));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Temp file that deletes itself.
struct TempPdf(PathBuf);

impl TempPdf {
    fn write(bytes: &[u8]) -> Result<Self, String> {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join("qrprint-desk");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = dir.join(format!("job-{}-{nanos}-{n}.pdf", std::process::id()));
        std::fs::write(&path, bytes).map_err(|e| format!("could not write temp file: {e}"))?;
        Ok(TempPdf(path))
    }
}

impl Drop for TempPdf {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Removes temp files left behind by a crash. Called before each print.
fn sweep_stale_temp_files() {
    let dir = std::env::temp_dir().join("qrprint-desk");
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let cutoff = SystemTime::now() - Duration::from_secs(3600);
    for entry in entries.flatten() {
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .map(|t| t < cutoff)
            .unwrap_or(false);
        if old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

pub fn print_pdf(bytes: &[u8], req: &PrintRequest) -> Result<(), String> {
    req.validate()?;
    if bytes.len() > MAX_PDF_BYTES {
        return Err("document is too large".into());
    }
    if !is_pdf(bytes) {
        return Err("document is not a PDF".into());
    }
    sweep_stale_temp_files();
    let file = TempPdf::write(bytes)?;
    platform::print(req, &file.0)
}

pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    let mut list = platform::list_printers()?;
    list.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
    Ok(list)
}

pub fn backend_status() -> BackendStatus {
    platform::backend_status()
}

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
    let trimmed = json.trim();
    if trimmed.is_empty() {
        return Ok(vec![]);
    }
    let rows: Vec<Row> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).map_err(|e| e.to_string())?
    } else {
        vec![serde_json::from_str(trimmed).map_err(|e| e.to_string())?]
    };
    Ok(rows
        .into_iter()
        .map(|r| PrinterInfo { name: r.name, is_default: r.default.unwrap_or(false) })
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

#[cfg(windows)]
mod platform {
    use super::*;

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
            Some(p) => BackendStatus {
                ready: true,
                backend: "SumatraPDF".into(),
                detail: p.display().to_string(),
            },
            None => BackendStatus {
                ready: false,
                backend: "SumatraPDF".into(),
                detail: "SumatraPDF.exe not found. Install SumatraPDF, or place SumatraPDF.exe next to this app, or set PRINTMONK_SUMATRA.".into(),
            },
        }
    }

    pub fn print(req: &PrintRequest, file: &Path) -> Result<(), String> {
        let exe = find_sumatra().ok_or_else(|| backend_status().detail)?;
        let mut cmd = command(&exe);
        cmd.args(sumatra_args(req, file));
        let out = run_with_timeout(cmd, PRINT_TIMEOUT)?;
        if out.status.success() {
            Ok(())
        } else {
            let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
            Err(if msg.is_empty() {
                format!("SumatraPDF failed (exit code {:?}). Is the printer name correct and online?", out.status.code())
            } else {
                msg
            })
        }
    }

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let mut cmd = command(Path::new("powershell.exe"));
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Printer | Select-Object Name,Default | ConvertTo-Json -Compress",
        ]);
        let out = run_with_timeout(cmd, LIST_TIMEOUT)?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        parse_windows_printers(&String::from_utf8_lossy(&out.stdout))
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;

    pub fn backend_status() -> BackendStatus {
        let ok = Command::new("lp").arg("-h").output().is_ok();
        BackendStatus {
            ready: ok,
            backend: "CUPS lp".into(),
            detail: if ok { "lp found".into() } else { "CUPS `lp` command not found".into() },
        }
    }

    pub fn print(req: &PrintRequest, file: &Path) -> Result<(), String> {
        let mut cmd = command(Path::new("lp"));
        cmd.args(lp_args(req, file));
        let out = run_with_timeout(cmd, PRINT_TIMEOUT)?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let queues = run_with_timeout({ let mut c = command(Path::new("lpstat")); c.arg("-e"); c }, LIST_TIMEOUT)?;
        let default = run_with_timeout({ let mut c = command(Path::new("lpstat")); c.arg("-d"); c }, LIST_TIMEOUT)?;
        Ok(parse_lpstat(
            &String::from_utf8_lossy(&queues.stdout),
            &String::from_utf8_lossy(&default.stdout),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req() -> PrintRequest {
        PrintRequest {
            printer: "HP LaserJet".into(),
            copies: 2,
            color: false,
            duplex: true,
            paper: "A4".into(),
            orientation: "portrait".into(),
            job_name: "Ravi - notes.pdf".into(),
        }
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
    fn print_rejects_non_pdf_before_touching_disk() {
        assert_eq!(print_pdf(b"hello", &req()).unwrap_err(), "document is not a PDF");
    }

    #[test]
    fn windows_printer_json_single_and_many() {
        let one = parse_windows_printers(r#"{"Name":"HP","Default":true}"#).unwrap();
        assert_eq!(one, vec![PrinterInfo { name: "HP".into(), is_default: true }]);
        let many = parse_windows_printers(r#"[{"Name":"A","Default":false},{"Name":"B","Default":null}]"#).unwrap();
        assert_eq!(many.len(), 2);
        assert!(!many[1].is_default);
        assert!(parse_windows_printers("").unwrap().is_empty());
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
    fn percent_decoding_matches_encode_uri_component() {
        assert_eq!(percent_decode("%7B%22a%22%3A%22%E0%A4%B9%22%7D").unwrap(), "{\"a\":\"ह\"}");
        assert_eq!(percent_decode("plain").unwrap(), "plain");
        assert!(percent_decode("%zz").is_none());
        assert_eq!(percent_decode("100%").unwrap(), "100%");
    }

    #[test]
    fn print_request_rejects_unknown_fields() {
        let bad = r#"{"printer":"","copies":1,"color":false,"duplex":false,"paper":"A4","orientation":"portrait","jobName":"x","path":"C:\\Windows"}"#;
        assert!(serde_json::from_str::<PrintRequest>(bad).is_err());
    }
}
