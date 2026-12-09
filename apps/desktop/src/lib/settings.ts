import { useEffect, useState } from 'react'

export interface LocalSettings {
  bwPrinter: string // '' = system default
  colorPrinter: string // '' = same as bwPrinter
  autoPrint: boolean
  sound: boolean
}

const KEY = 'qrprint.desk.settings'
const DEFAULTS: LocalSettings = { bwPrinter: '', colorPrinter: '', autoPrint: false, sound: true }

function load(): LocalSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function useLocalSettings() {
  const [settings, setSettings] = useState<LocalSettings>(load)
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings))
  }, [settings])
  const update = (patch: Partial<LocalSettings>) => setSettings(s => ({ ...s, ...patch }))
  return [settings, update] as const
}

export function printerFor(settings: LocalSettings, color: boolean): string {
  return color && settings.colorPrinter ? settings.colorPrinter : settings.bwPrinter
}
