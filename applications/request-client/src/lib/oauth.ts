import { authKeyValuesToMap, substitute } from './variables'
import type { OutgoingRequest, PostmanCollectionFile } from './types'

export interface ClientCredentialsSpec {
  tokenRequest: OutgoingRequest
  tokenName?: string
}

export function buildClientCredentialsTokenRequest(
  collection: PostmanCollectionFile,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): ClientCredentialsSpec | null {
  const auth = collection.auth
  if (!auth || auth.type !== 'oauth2' || !auth.oauth2) return null

  const map = authKeyValuesToMap(auth.oauth2)
  const grantType = substitute(map.grant_type ?? 'client_credentials', env, collectionVars)
  if (grantType !== 'client_credentials') {
    return null
  }

  const accessTokenUrl = substitute(
    map.accessTokenUrl ?? map.accessTokenURL ?? '',
    env,
    collectionVars,
  )
  if (!accessTokenUrl) return null

  const clientId = substitute(map.clientId ?? '', env, collectionVars)
  const clientSecret = substitute(map.clientSecret ?? '', env, collectionVars)
  const scope = substitute(map.scope ?? '', env, collectionVars)

  const clientAuth = map.client_authentication ?? 'header'
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  }

  const params = new URLSearchParams()
  params.set('grant_type', 'client_credentials')
  if (scope) params.set('scope', scope)

  if (clientAuth === 'body') {
    params.set('client_id', clientId)
    params.set('client_secret', clientSecret)
  } else {
    const encoded = btoa(`${clientId}:${clientSecret}`)
    headers['Authorization'] = `Basic ${encoded}`
  }

  return {
    tokenRequest: {
      method: 'POST',
      url: accessTokenUrl,
      headers,
      body: params.toString(),
    },
    tokenName: map.tokenName,
  }
}

export function extractAccessToken(responseBody: string): string | null {
  try {
    const json = JSON.parse(responseBody) as { access_token?: string }
    return json.access_token ?? null
  } catch {
    return null
  }
}

export type OAuthGrant = 'client_credentials' | 'authorization_code'

function substitutedOAuthMap(
  collection: PostmanCollectionFile,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): Record<string, string> | null {
  const auth = collection.auth
  if (!auth || auth.type !== 'oauth2' || !auth.oauth2) return null
  const raw = authKeyValuesToMap(auth.oauth2)
  const map: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    map[key] = substitute(value, env, collectionVars)
  }
  return map
}

export function oauthGrantType(
  collection: PostmanCollectionFile,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): OAuthGrant | null {
  const map = substitutedOAuthMap(collection, env, collectionVars)
  if (!map) return null
  const grant = map.grant_type || 'client_credentials'
  if (grant === 'client_credentials' || grant === 'authorization_code') return grant
  return null
}

export interface AuthorizationCodeSettings {
  authorizeUrl: string
  tokenUrl: string
  clientId: string
  clientSecret: string
  redirectUri: string
  scope: string
}

export function readAuthorizationCodeSettings(
  collection: PostmanCollectionFile,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): AuthorizationCodeSettings | null {
  const map = substitutedOAuthMap(collection, env, collectionVars)
  if (!map || map.grant_type !== 'authorization_code') return null
  const authorizeUrl = map.authUrl || map.authURL || ''
  const tokenUrl = map.accessTokenUrl || map.accessTokenURL || ''
  const redirectUri = map.redirect_uri || map.redirectUri || ''
  const clientId = map.clientId || ''
  if (!authorizeUrl || !tokenUrl || !redirectUri || !clientId) return null
  return {
    authorizeUrl,
    tokenUrl,
    clientId,
    clientSecret: map.clientSecret || '',
    redirectUri,
    scope: map.scope || '',
  }
}

export function buildAuthorizeUrl(
  settings: AuthorizationCodeSettings,
  state: string,
  codeChallenge: string,
): string {
  const url = new URL(settings.authorizeUrl)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', settings.clientId)
  url.searchParams.set('redirect_uri', settings.redirectUri)
  if (settings.scope) url.searchParams.set('scope', settings.scope)
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return url.toString()
}

export function authorizationCodeTokenBody(
  settings: AuthorizationCodeSettings,
  code: string,
  codeVerifier: string,
): string {
  const params = new URLSearchParams()
  params.set('grant_type', 'authorization_code')
  params.set('code', code)
  params.set('redirect_uri', settings.redirectUri)
  params.set('client_id', settings.clientId)
  params.set('code_verifier', codeVerifier)
  if (settings.clientSecret) params.set('client_secret', settings.clientSecret)
  return params.toString()
}