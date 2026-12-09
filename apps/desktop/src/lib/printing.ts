import { invoke } from '@tauri-apps/api/core'
import type { Orientation, PaperSize } from '@rules'

export interface PrinterInfo {
  name: string
  is_default: boolean
}

export interface BackendStatus {
  ready: boolean
  backend: string
  detail: string
}

export interface PrintRequest {
  printer: string
  copies: number
  color: boolean
  duplex: boolean
  paper: PaperSize
  orientation: Orientation
  jobName: string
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

/** Sends the PDF bytes as the raw IPC body; options go in a header. */
export async function printPdf(pdf: Uint8Array, req: PrintRequest): Promise<void> {
  if (!isTauri()) throw new Error('Printing only works inside the desktop app')
  await invoke('print_pdf', pdf, {
    headers: { 'x-print-request': encodeURIComponent(JSON.stringify(req)) },
  })
}
