// Business details shown on the landing and legal pages. Brand values come
// from shared/brand.ts. Optional fields set to null are left out of the pages.
// Razorpay activation and India's DPDP Act may ask for a postal address and a
// named grievance officer: add them here when available.
//
// NOTE: "PrintMonk" trademark and domain availability are UNVERIFIED. The legal
// name must match the KYC name used with the payment provider.
import { brand, stable } from '@brand'

export const site = {
  product: brand.name,
  deskName: brand.deskName,
  formerName: brand.formerName,
  legalName: brand.name,
  address: null as string | null,
  email: brand.supportEmail,
  phone: null as string | null,
  grievanceOfficer: null as string | null,
  github: stable.repo,
  // Fixed-name asset on every release, so this always starts the newest installer.
  download: stable.downloadUrl,
  releases: `${stable.repo}/releases`,
  lastUpdated: '12 December 2026',
}
