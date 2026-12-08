import { describe, expect, it, vi } from 'vitest'
import { authKeyValuesToMap, substitute } from './variables'

describe('substitute', () => {
  it('resolves environment over collection', () => {
    expect(
      substitute('{{api-host}}/x', { 'api-host': 'http://env' }, { 'api-host': 'http://col' }),
    ).toBe('http://env/x')
  })

  it('ignores list-shaped auth fields and keeps string fields', () => {
    expect(
      authKeyValuesToMap([
        { key: 'grant_type', value: 'client_credentials' },
        { key: 'authRequestParams', value: [{ key: 'auth_workflow', value: 'managed_user' }] as never },
      ]),
    ).toEqual({ grant_type: 'client_credentials' })
  })

  it('resolves $randomUUID', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'fixed-uuid' })
    try {
      expect(substitute('id-{{$randomUUID}}', {}, {})).toBe('id-fixed-uuid')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})