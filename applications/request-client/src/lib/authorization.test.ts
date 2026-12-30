import { describe, expect, it } from 'vitest'
import {
  authorizationFieldsEqual,
  authorizationIdForSource,
  authorizationSaveConflict,
  authorizationSecretPath,
  authorizationSlug,
  authorizationYamlPath,
  blankAuthorizationFields,
  findAuthorizationByYamlPath,
} from './authorization'
import {
  authorizationTokenClearPatches,
  authorizationTokenTargets,
  readAuthorizationTokenPreview,
} from './authorizationTokenStorage'

describe('authorization files', () => {
  it('builds a stable yaml path and a matching secret path', () => {
    expect(authorizationSlug('App QA')).toBe('app-qa')
    expect(authorizationYamlPath('  Example — Auth  ')).toBe(
      'authorizations/example-auth.authorization.yaml',
    )
    expect(
      authorizationSecretPath('authorizations/example-auth.authorization.yaml'),
    ).toBe('sensitive/authorizations/example-auth.client-secret')
    expect(authorizationIdForSource('authorizations/app-qa.authorization.yaml')).toBe(
      'authorization:app-qa',
    )
  })

  it('rejects names and paths that cannot be stored safely', () => {
    expect(() => authorizationSlug('...')).toThrow(/letter or number/)
    expect(() => authorizationSecretPath('authorizations/../secret.authorization.yaml')).toThrow(
      /authorizations/,
    )
    expect(() => authorizationSecretPath('environments/app.authorization.yaml')).toThrow(
      /authorizations/,
    )
  })

  it('detects slug collisions regardless of name casing', () => {
    const catalog = [
      {
        name: 'Portal QA',
        sourceFile: 'authorizations/portal-qa.authorization.yaml',
      },
    ]
    expect(authorizationSaveConflict('Portal QA', catalog)).toMatch(/Portal QA/)
    expect(findAuthorizationByYamlPath('portal qa', catalog)?.name).toBe('Portal QA')
    expect(authorizationSaveConflict('Portal', catalog, catalog[0]!.sourceFile)).toBeNull()
  })

  it('treats a blank draft as clean until a field changes', () => {
    const blank = blankAuthorizationFields()
    expect(authorizationFieldsEqual(blank, blank)).toBe(true)
    expect(authorizationFieldsEqual(blank, { ...blank, clientSecret: 'pasted' })).toBe(false)
  })
})

describe('authorization token storage', () => {
  it('stores client credentials in the named environment key when set', () => {
    const app = authorizationTokenTargets('client_credentials', 'session-token')
    const user = authorizationTokenTargets('authorization_code', 'user-token')
    expect(app.envKeys).toEqual(['session-token'])
    expect(user.envKeys).toEqual(['user-token'])
    expect(readAuthorizationTokenPreview(app, { 'user-token': 'user-jwt' }, undefined)).toBeNull()
    expect(readAuthorizationTokenPreview(user, { 'user-token': 'user-jwt' }, 'app-jwt')).toBe(
      'user-jwt',
    )
  })

  it('clears only the active configuration env keys', () => {
    const app = authorizationTokenTargets('client_credentials', 'session-token')
    expect(authorizationTokenClearPatches(app)).toEqual({
      'session-token': '',
    })
    expect(authorizationTokenClearPatches(app)).not.toHaveProperty('user-token')
  })

  it('defaults client credentials to access-token and the collection', () => {
    const targets = authorizationTokenTargets('client_credentials', '')
    expect(targets.envKeys).toEqual(['access-token'])
    expect(targets.usesCollectionToken).toBe(true)
    expect(authorizationTokenClearPatches(targets)).toEqual({ 'access-token': '' })
    expect(readAuthorizationTokenPreview(targets, {}, 'collection-jwt')).toBe('collection-jwt')
  })

  it('stores authorization-code tokens on the collection when no env key is set', () => {
    const targets = authorizationTokenTargets('authorization_code', '')
    expect(targets.envKeys).toEqual([])
    expect(targets.usesCollectionToken).toBe(true)
    expect(readAuthorizationTokenPreview(targets, { 'access-token': 'ignored' }, 'user-jwt')).toBe(
      'user-jwt',
    )
  })
})
