import { describe, expect, it } from 'vitest'
import { environmentVariableKeyError, isEnvironmentDraftDirty } from './environmentDraft'

describe('isEnvironmentDraftDirty', () => {
  const saved = { host: 'http://localhost', token: 'abc' }

  it('is clean before any edit', () => {
    expect(isEnvironmentDraftDirty(saved, null)).toBe(false)
  })

  it('is clean when the draft matches the saved values', () => {
    expect(isEnvironmentDraftDirty(saved, { ...saved })).toBe(false)
  })

  it('is dirty when a value changes', () => {
    expect(isEnvironmentDraftDirty(saved, { ...saved, host: 'http://qa' })).toBe(true)
  })

  it('is dirty when a key is added or removed', () => {
    expect(isEnvironmentDraftDirty(saved, { host: 'http://localhost' })).toBe(true)
    expect(isEnvironmentDraftDirty(saved, { ...saved, extra: '1' })).toBe(true)
  })
})

describe('environmentVariableKeyError', () => {
  it('requires a non-empty trimmed name', () => {
    expect(environmentVariableKeyError('', ['host'])).toBe('Enter a variable name.')
    expect(environmentVariableKeyError('   ', ['host'])).toBe('Enter a variable name.')
  })

  it('rejects duplicate keys', () => {
    expect(environmentVariableKeyError('host', ['host', 'token'])).toBe('“host” already exists.')
  })

  it('accepts a new name', () => {
    expect(environmentVariableKeyError('api-host', ['host'])).toBeNull()
    expect(environmentVariableKeyError('  api-host  ', ['host'])).toBeNull()
  })
})
