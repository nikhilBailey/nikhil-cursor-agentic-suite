import { describe, expect, it } from 'vitest'
import { assertLoopbackRedirect } from './oauthLogin'

describe('assertLoopbackRedirect', () => {
  it('accepts a localhost callback with a port', () => {
    const url = assertLoopbackRedirect('http://127.0.0.1:8182/callback')
    expect(url.port).toBe('8182')
    expect(url.pathname).toBe('/callback')
  })

  it('rejects the portal callback', () => {
    expect(() =>
      assertLoopbackRedirect('https://app.example.com/oauth/callback'),
    ).toThrow(/localhost/)
  })
})
