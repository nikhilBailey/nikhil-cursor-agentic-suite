import { describe, expect, it } from 'vitest'
import { assertNoEmptyUrlPathSegments, runTestScripts } from './scripts'
import type { ProxyResponse } from './types'

const response: ProxyResponse = {
  status: 200,
  statusText: 'OK',
  headers: {},
  body: '{"id":"42"}',
  elapsedMs: 3,
}

describe('runTestScripts', () => {
  it('runs pm.environment.set and tests', () => {
    const result = runTestScripts(
      [
        "pm.test('ok', function () { pm.response.to.have.status(200); });",
        'const body = pm.response.json();',
        "pm.environment.set('account-id', body.id);",
      ],
      response,
      {},
    )
    expect(result.tests[0]?.passed).toBe(true)
    expect(result.envPatches['account-id']).toBe('42')
  })

  it('supports chai-style string and non-empty assertions', () => {
    const tokenResponse: ProxyResponse = {
      ...response,
      body: '{"access_token":"jwt-here"}',
    }
    const result = runTestScripts(
      [
        "pm.test('token', function () {",
        '  const body = pm.response.json();',
        "  pm.expect(body.access_token).to.be.a('string').and.not.empty;",
        "  pm.environment.set('session-token', body.access_token);",
        '});',
      ],
      tokenResponse,
      {},
    )
    expect(result.tests[0]?.passed).toBe(true)
    expect(result.envPatches['session-token']).toBe('jwt-here')
  })

  it('supports pm.expect(x).to.be.true', () => {
    const result = runTestScripts(
      ["pm.test('flag', function () { pm.expect(true).to.be.true; });"],
      response,
      {},
    )
    expect(result.tests[0]?.passed).toBe(true)
  })
})

describe('assertNoEmptyUrlPathSegments', () => {
  it('allows query values that contain another URL', () => {
    expect(() =>
      assertNoEmptyUrlPathSegments(
        'https://api.example.com/oauth/authorize?redirect_uri=http://127.0.0.1/callback',
      ),
    ).not.toThrow()
  })

  it('rejects an empty path segment', () => {
    expect(() => assertNoEmptyUrlPathSegments('https://api.example.com/users//profile')).toThrow(
      /empty path segment/,
    )
  })
})