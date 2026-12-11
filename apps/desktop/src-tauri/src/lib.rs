mod printing;

use printing::{BackendStatus, PrintRequest, PrinterInfo};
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

/// Prints a PDF. The document arrives as the raw IPC body (no base64/JSON
/// bloat); options travel as URI-encoded JSON in the `x-print-request`
/// header (headers must be ASCII, file names may not be).
#[tauri::command]
async fn print_pdf(request: Request<'_>) -> Result<(), String> {
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err("expected the PDF as a raw binary body".into()),
    };
    let header = request
        .headers()
        .get("x-print-request")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing x-print-request header")?;
    let json = printing::percent_decode(header).ok_or("x-print-request is not valid UTF-8")?;
    let req: PrintRequest =
        serde_json::from_str(&json).map_err(|e| format!("invalid print options: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || printing::print_pdf(&bytes, &req))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Opens checkout / download links in the default browser. Which URLs
        // may be opened is restricted in capabilities/default.json.
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            list_printers,
            printing_backend_status,
            print_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running PrintMonk Desk");
}
