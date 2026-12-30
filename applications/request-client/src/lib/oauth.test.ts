import { describe, expect, it } from 'vitest'
import fixture from './fixtures/sample-collection.json'
import { blankAuthorizationFields } from './authorization'
import {
  buildClientCredentialsTokenRequest,
  buildClientCredentialsFromFields,
  buildClientCredentialsFromFieldsOrThrow,
  clientCredentialsTokenError,
  extractAccessToken,
  authorizationFieldsFromCollection,
  authorizationCodeTokenBody,
  buildAuthorizeUrl,
  readAuthorizationCodeFromFields,
  readAuthorizationCodeSettings,
} from './oauth'
import type { PostmanCollectionFile } from './types'

describe('buildClientCredentialsTokenRequest', () => {
  it('builds basic-auth token request', () => {
    const spec = buildClientCredentialsTokenRequest(
      fixture as PostmanCollectionFile,
      {
        'client-id': 'my-id',
        'client-secret': 'my-secret',
        'api-host': 'http://127.0.0.1:9876',
      },
      {},
    )
    expect(spec).not.toBeNull()
    expect(spec!.tokenRequest.url).toBe('http://127.0.0.1:9876/oauth/token')
    expect(spec!.tokenRequest.headers.Authorization).toMatch(/^Basic /)
    expect(spec!.tokenRequest.body).toContain('grant_type=client_credentials')
  })
})

describe('authorization configurations', () => {
  it('builds client credentials from pasted or variable values', () => {
    const fields = {
      ...blankAuthorizationFields(),
      grant: 'client_credentials' as const,
      tokenUrl: '{{auth-host}}/oauth/token',
      clientId: 'pasted-id',
      clientSecret: '{{client-secret}}',
      scope: 'openid',
      clientAuthentication: 'body' as const,
    }
    const spec = buildClientCredentialsFromFields(
      fields,
      { 'auth-host': 'https://auth.example.com', 'client-secret': 'pasted-secret' },
      {},
    )
    expect(spec?.tokenRequest.url).toBe('https://auth.example.com/oauth/token')
    expect(spec?.tokenRequest.headers.Authorization).toBeUndefined()
    expect(spec?.tokenRequest.body).toContain('client_id=pasted-id')
    expect(spec?.tokenRequest.body).toContain('client_secret=pasted-secret')
  })

  it('falls back to client-secret on the active environment', () => {
    const fields = {
      ...blankAuthorizationFields(),
      grant: 'client_credentials' as const,
      tokenUrl: 'https://auth.example.com/oauth/token',
      clientId: 'app-client',
      clientSecret: '',
    }
    const spec = buildClientCredentialsFromFieldsOrThrow(fields, { 'client-secret': 'from-env' }, {})
    expect(spec.tokenRequest.headers.Authorization).toBe(`Basic ${btoa('app-client:from-env')}`)
  })

  it('rejects unresolved client credentials values', () => {
    const fields = {
      ...blankAuthorizationFields(),
      grant: 'client_credentials' as const,
      tokenUrl: '{{auth-host}}/oauth/token',
      clientId: '{{oauth-client-id}}',
      clientSecret: '{{oauth-client-secret}}',
    }
    expect(buildClientCredentialsFromFields(fields, {}, {})).toBeNull()
    expect(() =>
      buildClientCredentialsFromFieldsOrThrow(fields, { 'auth-host': 'https://auth.example.com' }, {}),
    ).toThrow(/Client ID/)
  })

  it('explains invalid_client responses from the token endpoint', () => {
    const message = clientCredentialsTokenError(
      401,
      '{"error": "invalid_client", "error_description": "Request client id not registered."}',
    )
    expect(message).toContain('client id not registered')
    expect(message).toContain('client secret')
  })

  it('builds authorization code settings from the saved configuration', () => {
    const fields = {
      ...blankAuthorizationFields(),
      grant: 'authorization_code' as const,
      authorizeUrl: '{{auth-host}}/oauth/authorize',
      tokenUrl: '{{auth-host}}/oauth/token',
      clientId: 'pasted-id',
      redirectUri: 'http://127.0.0.1:8182/callback',
      scope: 'openid',
    }
    const settings = readAuthorizationCodeFromFields(
      fields,
      { 'auth-host': 'https://auth.example.com' },
      {},
    )
    expect(settings?.authorizeUrl).toBe('https://auth.example.com/oauth/authorize')
    expect(settings?.clientId).toBe('pasted-id')
    expect(settings?.clientSecret).toBe('')
  })
})

describe('extractAccessToken', () => {
  it('parses access_token', () => {
    expect(extractAccessToken('{"access_token":"abc"}')).toBe('abc')
  })
})

describe('authorizationFieldsFromCollection', () => {
  it('maps collection client credentials oauth2', () => {
    const fields = authorizationFieldsFromCollection(
      {
        info: { name: 'Catalog' },
        item: [],
        auth: {
          type: 'oauth2',
          oauth2: [
            { key: 'grant_type', value: 'client_credentials' },
            { key: 'accessTokenUrl', value: '{{auth-host}}/oauth/token' },
            { key: 'clientId', value: '{{client-id}}' },
            { key: 'clientSecret', value: '{{client-secret}}' },
            { key: 'scope', value: 'openid' },
          ],
        },
      },
      'Catalog',
    )
    expect(fields).toMatchObject({
      grant: 'client_credentials',
      tokenUrl: '{{auth-host}}/oauth/token',
      clientId: '{{client-id}}',
      scope: 'openid',
    })
  })
})

describe('authorization code settings', () => {
  const collection = {
    info: { name: 'DS' },
    item: [],
    auth: {
      type: 'oauth2' as const,
      oauth2: [
        { key: 'grant_type', value: 'authorization_code' },
        { key: 'authUrl', value: '{{id-host}}/oauth/authorize' },
        { key: 'accessTokenUrl', value: '{{id-host}}/oauth/token' },
        { key: 'clientId', value: '{{client-id}}' },
        { key: 'clientSecret', value: '{{client-secret}}' },
        { key: 'scope', value: '{{oauth-scope}}' },
        { key: 'redirect_uri', value: '{{oauth-redirect-uri}}' },
      ],
    },
  }

  it('builds a browser authorize URL with PKCE fields', () => {
    const settings = readAuthorizationCodeSettings(
      collection,
      {
        'id-host': 'https://auth.example.com',
        'client-id': 'app-client',
        'client-secret': '',
        'oauth-scope': 'openid profile',
        'oauth-redirect-uri': 'http://127.0.0.1:8182/callback',
      },
      {},
    )
    expect(settings).not.toBeNull()
    const url = new URL(buildAuthorizeUrl(settings!, 'state-1', 'challenge-1'))
    expect(url.origin + url.pathname).toBe('https://auth.example.com/oauth/authorize')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('client_id')).toBe('app-client')
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:8182/callback')
    expect(url.searchParams.get('scope')).toBe('openid profile')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorizationCodeTokenBody(settings!, 'auth-code', 'verifier')).toContain(
      'code_verifier=verifier',
    )
    expect(authorizationCodeTokenBody(settings!, 'auth-code', 'verifier')).not.toContain(
      'client_secret',
    )
  })
})