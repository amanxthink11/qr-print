import { describe, expect, it } from 'vitest'
import {
  cleanCustomerName,
  cleanFileName,
  isPdfMagic,
  isValidShopId,
  MAX_COPIES,
  parsePrintOptions,
  priceFor,
  sheetsFor,
  slugifyShopId,
} from '../supabase/functions/_shared/jobRules.ts'

describe('shop ids', () => {
  it('accepts lowercase slugs and rejects everything else', () => {
    expect(isValidShopId('ravi-prints')).toBe(true)
    expect(isValidShopId('abc')).toBe(true)
    expect(isValidShopId('ab')).toBe(false)
    expect(isValidShopId('-abc')).toBe(false)
    expect(isValidShopId('abc-')).toBe(false)
    expect(isValidShopId('ABC')).toBe(false)
    expect(isValidShopId('a/b/c')).toBe(false)
    expect(isValidShopId('../etc')).toBe(false)
    expect(isValidShopId('a'.repeat(41))).toBe(false)
    expect(isValidShopId(42)).toBe(false)
  })

  it('slugifies shop names into valid ids', () => {
    expect(slugifyShopId("Ravi's Print Hub!")).toBe('ravi-s-print-hub')
    expect(slugifyShopId('  Café  Xerox  ')).toBe('cafe-xerox')
    expect(isValidShopId(slugifyShopId('A'.repeat(60) + ' shop'))).toBe(true)
  })
})

describe('customer names', () => {
  it('trims, collapses whitespace and strips control / bidi characters', () => {
    expect(cleanCustomerName('  Asha   Rani \n')).toEqual({ ok: true, value: 'Asha Rani' })
    expect(cleanCustomerName('Evil\u202Egnp.exe')).toEqual({ ok: true, value: 'Evilgnp.exe' })
    expect(cleanCustomerName('आशा')).toEqual({ ok: true, value: 'आशा' })
  })

  it('rejects empty, too long and non-string names', () => {
    expect(cleanCustomerName('   ').ok).toBe(false)
    expect(cleanCustomerName('x'.repeat(61)).ok).toBe(false)
    expect(cleanCustomerName(undefined).ok).toBe(false)
  })
})

describe('file names', () => {
  it('keeps a readable base name and forces .pdf', () => {
    expect(cleanFileName('C:\\Users\\me\\Resume final.docx')).toBe('Resume final.pdf')
    expect(cleanFileName('../../etc/passwd')).toBe('passwd.pdf')
    expect(cleanFileName('<script>.pdf')).toBe('_script_.pdf')
    expect(cleanFileName('')).toBe('document.pdf')
    expect(cleanFileName('...')).toBe('document.pdf')
    expect(cleanFileName('a'.repeat(300)).length).toBeLessThanOrEqual(120)
  })
})

describe('print options', () => {
  it('defaults missing values', () => {
    expect(parsePrintOptions(undefined)).toEqual({
      ok: true,
      value: { copies: 1, color: false, duplex: false, paper: 'A4', orientation: 'portrait' },
    })
  })

  it('accepts valid options', () => {
    const r = parsePrintOptions({ copies: 3, color: true, duplex: true, paper: 'Legal', orientation: 'landscape' })
    expect(r).toEqual({ ok: true, value: { copies: 3, color: true, duplex: true, paper: 'Legal', orientation: 'landscape' } })
  })

  it('rejects anything out of range or of the wrong type', () => {
    expect(parsePrintOptions({ copies: 0 }).ok).toBe(false)
    expect(parsePrintOptions({ copies: MAX_COPIES + 1 }).ok).toBe(false)
    expect(parsePrintOptions({ copies: 1.5 }).ok).toBe(false)
    expect(parsePrintOptions({ copies: '2' }).ok).toBe(false)
    expect(parsePrintOptions({ color: 'yes' }).ok).toBe(false)
    expect(parsePrintOptions({ paper: 'A0' }).ok).toBe(false)
    expect(parsePrintOptions({ orientation: 'sideways' }).ok).toBe(false)
    expect(parsePrintOptions([]).ok).toBe(false)
    expect(parsePrintOptions('A4').ok).toBe(false)
  })
})

describe('pdf magic', () => {
  const enc = (s: string) => new TextEncoder().encode(s)
  it('detects PDFs, also with a short preamble', () => {
    expect(isPdfMagic(enc('%PDF-1.7\n'))).toBe(true)
    expect(isPdfMagic(enc('\ufeff  %PDF-1.4'))).toBe(true)
  })
  it('rejects other files', () => {
    expect(isPdfMagic(enc('<html>'))).toBe(false)
    expect(isPdfMagic(new Uint8Array())).toBe(false)
    expect(isPdfMagic(enc(' '.repeat(2000) + '%PDF-1.4'))).toBe(false)
  })
})

describe('sheets and price', () => {
  it('counts sheets for duplex and copies', () => {
    expect(sheetsFor(5, { copies: 2, duplex: false })).toBe(10)
    expect(sheetsFor(5, { copies: 2, duplex: true })).toBe(6)
  })
  it('prices per page side, null when the shop set no rate', () => {
    expect(priceFor(5, { copies: 2, color: false }, { bw: 200, color: 1000 })).toBe(2000)
    expect(priceFor(5, { copies: 1, color: true }, { bw: 200, color: 1000 })).toBe(5000)
    expect(priceFor(5, { copies: 1, color: true }, { bw: 200, color: null })).toBeNull()
  })
})
