import { describe, expect, it } from 'vitest'
import { runTestScripts } from './scripts'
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
})