import { invoke } from '@tauri-apps/api/core'
import type { Orientation, PaperSize } from '@rules'
import type { PrintOutcome } from './printFlow'

export interface PrinterInfo {
  name: string
  is_default: boolean
}

export interface BackendStatus {
  ready: boolean
  backend: string
  detail: string
}

export interface PrinterDiagnostics {
  name: string
  found: boolean
  isDefault: boolean
  ready: boolean
  blocking: string[]
  warnings: string[]
  queueLength: number
  queueErrors: string[]
}

export interface PrintRequest {
  printer: string
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
  orientation: Orientation
  jobName: string
  /** Print even if the printer reports a problem (owner checked it). */
  force?: boolean
  /** Closed page ranges such as "1-3,5" (validated again in Rust); omitted = all. */
  pages?: string
}

export const isTauri = () => '__TAURI_INTERNALS__' in window

export async function listPrinters(): Promise<PrinterInfo[]> {
  if (!isTauri()) return []
  return invoke<PrinterInfo[]>('list_printers')
}

export async function backendStatus(): Promise<BackendStatus> {
  if (!isTauri()) return { ready: false, backend: 'browser', detail: 'Run inside the desktop app to print.' }
  return invoke<BackendStatus>('printing_backend_status')
}

export async function printerDiagnostics(printer: string): Promise<PrinterDiagnostics> {
  if (!isTauri()) throw new Error('Printer checks only work inside the desktop app')
  return invoke<PrinterDiagnostics>('printer_diagnostics', { printer })
}

/**
 * Sends the PDF bytes as the raw IPC body; options go in a header.
 * Resolves with an honest outcome (sent / spooler finished / still queued);
 * rejects with { kind: 'definite' | 'uncertain', code, message }.
 */
export async function printPdf(pdf: Uint8Array, req: PrintRequest): Promise<PrintOutcome> {
  if (!isTauri()) throw { kind: 'definite', code: 'not_desktop', message: 'Printing only works inside the desktop app' }
  return invoke<PrintOutcome>('print_pdf', pdf, {
    headers: { 'x-print-request': encodeURIComponent(JSON.stringify(req)) },
  })
}
