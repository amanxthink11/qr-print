// Safety net for every test file: no real network access, ever.
// Tests must mock what they need; anything that slips through fails loudly
// instead of reaching the production backend.
import { vi } from 'vitest'

vi.stubGlobal('fetch', (input: unknown) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : String((input as Request)?.url ?? input)
  return Promise.reject(new Error(`Network access is blocked in tests (attempted: ${url})`))
})
