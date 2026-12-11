import { describe, expect, it } from 'vitest'
import { isValidUpiVpa, PLAN_LIMITS, PRO_PRICE_PAISE, upiPayLink } from '../supabase/functions/_shared/jobRules.ts'

describe('UPI ids', () => {
  it('accepts real-looking VPAs', () => {
    for (const v of ['ravi@okaxis', 'shop.name-1@ybl', '9876543210@paytm', 'a_b@oksbi']) {
      expect(isValidUpiVpa(v)).toBe(true)
    }
  })
  it('rejects anything that could break the link', () => {
    for (const v of ['', 'noatsign', '@bank', 'x@', 'a b@okaxis', 'a@ok&am=1', 'a@1bank', 'ravi@okaxis\n']) {
      expect(isValidUpiVpa(v)).toBe(false)
    }
  })
})

describe('upiPayLink', () => {
  it('builds an NPCI upi://pay link with the amount in rupees', () => {
    const link = upiPayLink({ vpa: 'ravi@okaxis', name: 'Ravi Xerox & Co', amountPaise: 2050, note: 'Print 1a2b3c4d' })
    const url = new URL(link)
    expect(url.protocol).toBe('upi:')
    expect(url.searchParams.get('pa')).toBe('ravi@okaxis')
    expect(url.searchParams.get('pn')).toBe('Ravi Xerox & Co')
    expect(url.searchParams.get('am')).toBe('20.50')
    expect(url.searchParams.get('cu')).toBe('INR')
    expect(url.searchParams.get('tn')).toBe('Print 1a2b3c4d')
    expect(link).not.toContain('+')
  })
  it('refuses bad payees and amounts', () => {
    expect(() => upiPayLink({ vpa: 'bad', name: 'x', amountPaise: 100, note: 'n' })).toThrow()
    expect(() => upiPayLink({ vpa: 'a@okaxis', name: 'x', amountPaise: 0, note: 'n' })).toThrow()
    expect(() => upiPayLink({ vpa: 'a@okaxis', name: 'x', amountPaise: 1.5, note: 'n' })).toThrow()
  })
  it('strips control characters from the payee name and note', () => {
    const url = new URL(upiPayLink({ vpa: 'a@okaxis', name: 'Shop‮', amountPaise: 100, note: 'x\ny' }))
    expect(url.searchParams.get('pn')).toBe('Shop')
    expect(url.searchParams.get('tn')).toBe('xy')
  })
})

describe('plans', () => {
  it('matches the database limits and advertised prices', () => {
    expect(PLAN_LIMITS).toEqual({ free: 100, pro: 10000 })
    expect(PRO_PRICE_PAISE).toEqual({ monthly: 19900, yearly: 149900 })
  })
})
