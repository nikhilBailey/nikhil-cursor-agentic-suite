import { describe, expect, it, vi } from 'vitest'
import { authKeyValuesToMap, lookupVariable, splitTemplate, substitute } from './variables'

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

describe('splitTemplate', () => {
  it('returns no parts for empty input', () => {
    expect(splitTemplate('')).toEqual([])
  })

  it('returns a single text part when there are no variables', () => {
    expect(splitTemplate('plain')).toEqual([{ kind: 'text', text: 'plain', start: 0 }])
  })

  it('splits variable tokens from surrounding text', () => {
    expect(splitTemplate('{{api-host}}/accounts/{{account-id}}')).toEqual([
      { kind: 'variable', text: '{{api-host}}', start: 0, name: 'api-host' },
      { kind: 'text', text: '/accounts/', start: 12 },
      { kind: 'variable', text: '{{account-id}}', start: 22, name: 'account-id' },
    ])
  })

  it('returns a single variable part for a lone token', () => {
    expect(splitTemplate('{{only}}')).toEqual([
      { kind: 'variable', text: '{{only}}', start: 0, name: 'only' },
    ])
  })

  it('splits adjacent variables without text between', () => {
    expect(splitTemplate('{{a}}{{b}}')).toEqual([
      { kind: 'variable', text: '{{a}}', start: 0, name: 'a' },
      { kind: 'variable', text: '{{b}}', start: 5, name: 'b' },
    ])
  })
})

describe('lookupVariable', () => {
  const dynamic = { kind: 'dynamic' as const }

  it.each([
    {
      name: 'prefers environment over collection',
      variable: 'api-host',
      env: { 'api-host': 'http://env' },
      collection: { 'api-host': 'http://col' },
      expected: { kind: 'value' as const, value: 'http://env', source: 'environment' as const },
    },
    {
      name: 'falls back to collection',
      variable: 'TEST_02',
      env: {},
      collection: { TEST_02: 'from-collection' },
      expected: { kind: 'value' as const, value: 'from-collection', source: 'collection' as const },
    },
    {
      name: 'prefers dynamic over env value for same key',
      variable: '$randomUUID',
      env: { $randomUUID: 'ignored' },
      collection: { $randomUUID: 'ignored' },
      expected: dynamic,
    },
    {
      name: 'trims dynamic variable names',
      variable: ' $randomUUID ',
      env: {},
      collection: {},
      expected: dynamic,
    },
    {
      name: 'marks unknown names as missing',
      variable: 'missing',
      env: {},
      collection: {},
      expected: { kind: 'missing' as const },
    },
  ])('$name', ({ variable, env, collection, expected }) => {
    expect(lookupVariable(variable, env, collection)).toEqual(expected)
  })

  it.each(['$randomUUID', '$timestamp', '$randomInt'])('marks %s as dynamic', (name) => {
    expect(lookupVariable(name, {}, {})).toEqual(dynamic)
  })
})