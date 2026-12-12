import type { PaymentStatus } from '@rules'

const KNOWN: readonly string[] = ['unpaid', 'unverified', 'paid']

/**
 * What the job status page may show about payment. Tolerates a database that
 * has not been migrated yet (no payment_status): then it behaves like v0.2.0,
 * a pay link and no payment state, never a broken label.
 */
export function paymentUi(job: { status: string; payment_status?: string | null }, hasPrice: boolean, hasPayLink: boolean) {
  const open = job.status !== 'rejected' && job.status !== 'expired'
  const known = typeof job.payment_status === 'string' && KNOWN.includes(job.payment_status)
  const state = (known ? job.payment_status : null) as PaymentStatus | null
  return {
    /** Payment status card (needs a price and a known state). */
    showStatus: open && hasPrice && state !== null,
    state,
    /** UPI deep link: only while nothing has been paid or reported. */
    showPayLink: open && hasPayLink && (state === null || state === 'unpaid'),
    /** "I have paid" needs the new database function. */
    showClaim: open && hasPayLink && state === 'unpaid',
  }
}
