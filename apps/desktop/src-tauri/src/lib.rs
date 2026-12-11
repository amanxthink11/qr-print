mod lifecycle;
mod printing;

use lifecycle::{PrintFailure, PrintOutcome};
use printing::{BackendStatus, PrintRequest, PrinterDiagnostics, PrinterInfo};
use tauri::ipc::{InvokeBody, Request};

/// Installed printers, default first.
#[tauri::command]
async fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    tauri::async_runtime::spawn_blocking(printing::list_printers)
        .await
        .map_err(|e| e.to_string())?
}

/// Whether this PC can print silently (SumatraPDF on Windows, CUPS `lp` elsewhere).
#[tauri::command]
fn printing_backend_status() -> BackendStatus {
    printing::backend_status()
}

/// Printer health for the Settings panel: found, ready, problems, queue.
/// An empty name means the system default printer.
#[tauri::command]
async fn printer_diagnostics(printer: String) -> Result<PrinterDiagnostics, String> {
    tauri::async_runtime::spawn_blocking(move || printing::diagnostics(&printer))
        .await
        .map_err(|e| e.to_string())?
}

/// Prints a PDF. The document arrives as the raw IPC body (no base64/JSON
/// bloat); options travel as URI-encoded JSON in the `x-print-request`
/// header (headers must be ASCII, file names may not be).
///
/// Resolves to an honest [`PrintOutcome`] (spooled / spooler finished / still
/// queued) or rejects with a [`PrintFailure`] that says whether retrying is
/// safe (`definite`) or might print twice (`uncertain`).
#[tauri::command]
async fn print_pdf(request: Request<'_>) -> Result<PrintOutcome, PrintFailure> {
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err(PrintFailure::definite("bad_ipc", "expected the PDF as a raw binary body")),
    };
    let header = request
        .headers()
        .get("x-print-request")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| PrintFailure::definite("bad_ipc", "missing x-print-request header"))?;
    let json = printing::percent_decode(header).ok_or_else(|| PrintFailure::definite("bad_ipc", "x-print-request is not valid UTF-8"))?;
    let req: PrintRequest =
        serde_json::from_str(&json).map_err(|e| PrintFailure::definite("bad_ipc", format!("invalid print options: {e}")))?;

    tauri::async_runtime::spawn_blocking(move || printing::print_pdf(&bytes, &req))
        .await
        .map_err(|e| PrintFailure::uncertain("internal", format!("print task crashed: {e}")))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Nothing can be printing before the app starts: remove leftovers from a
    // crash or power cut.
    printing::cleanup_temp_on_startup();

    tauri::Builder::default()
        // Opens checkout / download links in the default browser. Which URLs
        // may be opened is restricted in capabilities/default.json.
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            list_printers,
            printing_backend_status,
            printer_diagnostics,
            print_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running PrintMonk Desk");
}
