import { describe, expect, it } from 'vitest'
import fixture from './fixtures/sample-collection.json'
import { buildClientCredentialsTokenRequest, extractAccessToken, authorizationCodeTokenBody, buildAuthorizeUrl, readAuthorizationCodeSettings } from './oauth'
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

describe('extractAccessToken', () => {
  it('parses access_token', () => {
    expect(extractAccessToken('{"access_token":"abc"}')).toBe('abc')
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
        'client-id': 'portal-client',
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
    expect(url.searchParams.get('client_id')).toBe('portal-client')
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