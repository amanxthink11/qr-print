// Single source of truth for the PrintMonk brand.
// Imported by the portal and the desktop app as `@brand`.
// Pure data: no imports, no DOM, no Node, so any runtime can load it.
//
// COMPATIBILITY: values under `stable` must NOT change. They are baked into
// installed desktop apps, printed QR posters, customers' browsers and saved
// settings. See docs/product/PHASE-0-AUDIT.md §6.

export const brand = {
  name: 'PrintMonk',
  /** The shop counter app. */
  deskName: 'PrintMonk Desk',
  tagline: 'Scan. Upload. Print.',
  taglineHi: 'स्कैन करें। अपलोड करें। प्रिंट करें।',
  /** Shown where existing users may look for the old name. */
  formerName: 'QR Print',
  colors: {
    primary: '#2563EB',
    primaryHover: '#1D4ED8',
    dark: '#0F172A',
    background: '#F8FAFC',
    success: '#10B981',
    /** Text-safe success colour on white (WCAG AA); #10B981 is for fills. */
    successText: '#047857',
  },
  supportEmail: 'support@amanxthink11.com',
} as const

export const stable = {
  /** Tauri bundle identifier: owns the app's data folder (sessions, settings). Never change. */
  appIdentifier: 'org.qrprint.desk',
  /** Current portal origin; printed on every existing QR poster. Must keep serving /s/ and /j/. */
  portalOrigin: 'https://qr-print-omega.vercel.app',
  /** Portal routes printed on posters and shared with customers. */
  shopPath: (shopId: string) => `/s/${shopId}`,
  jobPath: (jobId: string, token: string) => `/j/${jobId}#${token}`,
  /** localStorage keys in shops' and customers' browsers. Keep the old names. */
  storageKeys: {
    customerName: 'qrprint.name',
    recentJobs: 'qrprint.recentJobs',
    language: 'qrprint.lang',
    deskSettings: 'qrprint.desk.settings',
  },
  repo: 'https://github.com/amanxthink11/qr-print',
  /** Download link used by the website. The old asset name stays on every release. */
  downloadUrl: 'https://github.com/amanxthink11/qr-print/releases/latest/download/QR-Print-Desk-setup.exe',
  /** New asset name, also attached from the first PrintMonk release onwards. */
  downloadAssetName: 'PrintMonk-Desk-setup.exe',
  legacyDownloadAssetName: 'QR-Print-Desk-setup.exe',
} as const
