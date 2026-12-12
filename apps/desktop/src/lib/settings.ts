import { useEffect, useState } from 'react'
import { stable } from '@brand'
import { DEFAULT_POSTER, normalizePoster, type PosterOptions } from './poster'

/** What the shop told us about a printer (Windows cannot always tell). */
export interface PrinterCaps {
  bwOnly?: boolean
  noDuplex?: boolean
}

export interface LocalSettings {
  bwPrinter: string // '' = system default
  colorPrinter: string // '' = same as bwPrinter
  autoPrint: boolean
  sound: boolean
  /** Keyed by printer name ('' = system default). */
  printerCaps: Record<string, PrinterCaps>
  poster: PosterOptions
}

// Kept from QR Print so shops keep their printer choice after the rebrand.
const KEY = stable.storageKeys.deskSettings
const DEFAULTS: LocalSettings = {
  bwPrinter: '',
  colorPrinter: '',
  autoPrint: false,
  sound: true,
  printerCaps: {},
  poster: DEFAULT_POSTER,
}

export function loadSettings(raw: string | null): LocalSettings {
  try {
    const parsed = JSON.parse(raw ?? '{}') as Partial<LocalSettings>
    const caps = parsed.printerCaps && typeof parsed.printerCaps === 'object' ? parsed.printerCaps : {}
    return { ...DEFAULTS, ...parsed, printerCaps: caps, poster: normalizePoster(parsed.poster) }
  } catch {
    return { ...DEFAULTS }
  }
}

export function useLocalSettings() {
  const [settings, setSettings] = useState<LocalSettings>(() => loadSettings(localStorage.getItem(KEY)))
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings))
  }, [settings])
  const update = (patch: Partial<LocalSettings>) => setSettings(s => ({ ...s, ...patch }))
  return [settings, update] as const
}

export function printerFor(settings: LocalSettings, color: boolean): string {
  return color && settings.colorPrinter ? settings.colorPrinter : settings.bwPrinter
}

/** A warning when the chosen printer cannot do what the job asks for. */
export function printerWarning(settings: LocalSettings, job: { color: boolean; duplex: boolean }): string | undefined {
  const name = printerFor(settings, job.color)
  const caps = settings.printerCaps[name] ?? {}
  const label = name || 'The default printer'
  if (job.color && caps.bwOnly) return `${label} is set as black & white only: this colour job will print in grey.`
  if (job.duplex && caps.noDuplex) return `${label} is set as one-sided only: turn pages by hand or print one-sided.`
  return undefined
}
