// Business details shown on the landing and legal pages.
// Optional fields set to null are left out of the pages entirely.
// Razorpay activation and India's DPDP Act may ask for a postal address and a
// named grievance officer: add them here when available.
export const site = {
  product: 'QR Print',
  legalName: 'QR Print',
  address: null as string | null,
  email: 'support@amanxthink11.com',
  phone: null as string | null,
  grievanceOfficer: null as string | null,
  github: 'https://github.com/amanxthink11/qr-print',
  // Fixed-name asset on every release, so this always starts the newest installer.
  download: 'https://github.com/amanxthink11/qr-print/releases/latest/download/QR-Print-Desk-setup.exe',
  releases: 'https://github.com/amanxthink11/qr-print/releases',
  lastUpdated: '11 December 2026',
}
