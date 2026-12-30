import type { AuthorizationFields, AuthorizationGrant } from './authorization'
import { authKeyValuesToMap, substitute } from './variables'
import type { OutgoingRequest, PostmanCollectionFile } from './types'

export interface ClientCredentialsSpec {
  tokenRequest: OutgoingRequest
  tokenName?: string
}

function requireResolvedField(
  label: string,
  template: string,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): string {
  const value = substitute(template, env, collectionVars).trim()
  if (!value) {
    throw new Error(`${label} is empty after resolving variables.`)
  }
  if (value.includes('{{')) {
    throw new Error(
      `${label} is unresolved (${value}). Set it on the Environment tab and save, or paste a literal value on the Authorize tab.`,
    )
  }
  return value
}

function oauthTokenProxyError(status: number, body: string): string {
  try {
    const json = JSON.parse(body) as {
      error?: string
      error_description?: string
    }
    const detail = json.error_description ?? json.error
    if (detail) {
      if (detail.includes('client id not registered')) {
        return `${detail} (HTTP ${status}). Check the client id, client secret, and whether this client authenticates with HTTP Basic or a client certificate.`
      }
      return `${detail} (HTTP ${status})`
    }
  } catch {
    // not JSON
  }
  return `Token request failed (HTTP ${status}): ${body}`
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

export function buildClientCredentialsFromFields(
  fields: AuthorizationFields,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): ClientCredentialsSpec | null {
  try {
    return buildClientCredentialsFromFieldsOrThrow(fields, env, collectionVars)
  } catch {
    return null
  }
}

export function buildClientCredentialsFromFieldsOrThrow(
  fields: AuthorizationFields,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): ClientCredentialsSpec {
  if (fields.grant !== 'client_credentials') {
    throw new Error('Active authorization is not client credentials.')
  }
  const accessTokenUrl = requireResolvedField('Token URL', fields.tokenUrl, env, collectionVars)
  const clientId = requireResolvedField('Client ID', fields.clientId, env, collectionVars)
  let clientSecret = substitute(fields.clientSecret, env, collectionVars).trim()
  if (!clientSecret) clientSecret = env['client-secret']?.trim() ?? ''
  if (!clientSecret) {
    throw new Error(
      'Client secret is empty. Paste it on the Authorize tab, save sensitive/authorizations/*.client-secret, or set client-secret on the active environment.',
    )
  }
  const scope = substitute(fields.scope, env, collectionVars).trim()
  const clientAuth = fields.clientAuthentication === 'body' ? 'body' : 'header'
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
    headers['Authorization'] = `Basic ${btoa(`${clientId}:${clientSecret}`)}`
  }
  return {
    tokenRequest: {
      method: 'POST',
      url: accessTokenUrl,
      headers,
      body: params.toString(),
      mtls: false,
    },
  }
}

export function clientCredentialsTokenError(status: number, body: string): string {
  return oauthTokenProxyError(status, body)
}

export function extractAccessToken(responseBody: string): string | null {
  try {
    const json = JSON.parse(responseBody) as { access_token?: string }
    return json.access_token ?? null
  } catch {
    return null
  }
}

export interface JwtPayloadPreview {
  identityType?: string
  sub?: string
  scope?: string
}

export function decodeJwtPayload(token: string): JwtPayloadPreview | null {
  const parts = token.split('.')
  if (parts.length < 2) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = JSON.parse(atob(base64)) as {
      identity_type?: string
      sub?: string
      scope?: string
    }
    return {
      identityType: json.identity_type,
      sub: json.sub,
      scope: json.scope,
    }
  } catch {
    return null
  }
}

export function jwtPayloadSummary(token: string): string | null {
  const payload = decodeJwtPayload(token)
  if (!payload) return null
  const parts: string[] = []
  if (payload.identityType) parts.push(`${payload.identityType} token`)
  if (payload.sub) parts.push(`sub ${payload.sub.slice(0, 8)}…`)
  if (payload.scope) parts.push(`scope ${payload.scope}`)
  return parts.join(' · ')
}

export type OAuthGrant = 'client_credentials' | 'authorization_code'

/** Map collection-level Postman OAuth2 auth into Authorize-tab fields (unsubstituted templates). */
export function authorizationFieldsFromCollection(
  collection: PostmanCollectionFile,
  name: string,
): AuthorizationFields | null {
  const auth = collection.auth
  if (!auth || auth.type !== 'oauth2' || !auth.oauth2) return null
  const map = authKeyValuesToMap(auth.oauth2)
  const grantRaw = (map.grant_type || 'client_credentials').trim()
  const grant: AuthorizationGrant =
    grantRaw === 'authorization_code' ? 'authorization_code' : 'client_credentials'
  const tokenUrl = map.accessTokenUrl || map.accessTokenURL || ''
  if (!tokenUrl) return null
  return {
    name,
    grant,
    tokenUrl,
    clientId: map.clientId || '',
    clientSecret: map.clientSecret || '',
    scope: map.scope || '',
    clientAuthentication: map.client_authentication === 'body' ? 'body' : 'header',
    authorizeUrl: map.authUrl || map.authURL || '',
    redirectUri: map.redirect_uri || map.redirectUri || '',
    tokenEnvKey: '',
  }
}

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

export function readAuthorizationCodeFromFields(
  fields: AuthorizationFields,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): AuthorizationCodeSettings | null {
  if (fields.grant !== 'authorization_code') return null
  const authorizeUrl = substitute(fields.authorizeUrl, env, collectionVars).trim()
  const tokenUrl = substitute(fields.tokenUrl, env, collectionVars).trim()
  const redirectUri = substitute(fields.redirectUri, env, collectionVars).trim()
  const clientId = substitute(fields.clientId, env, collectionVars).trim()
  if (!authorizeUrl || !tokenUrl || !redirectUri || !clientId) return null
  return {
    authorizeUrl,
    tokenUrl,
    clientId,
    clientSecret: substitute(fields.clientSecret, env, collectionVars),
    redirectUri,
    scope: substitute(fields.scope, env, collectionVars),
  }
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