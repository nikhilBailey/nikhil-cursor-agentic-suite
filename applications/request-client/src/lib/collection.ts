import {
  authKeyValuesToMap,
  collectionVariablesToMap,
  substitute,
} from './variables'
import type {
  OutgoingRequest,
  PostmanAuth,
  PostmanCollectionFile,
  PostmanItem,
  PostmanRequest,
  RequestLeaf,
  StoredCollection,
} from './types'

function newId(): string {
  return crypto.randomUUID()
}

export function collectionIdFromFile(file: PostmanCollectionFile): string {
  return file.info._postman_id ?? newId()
}

export function environmentIdFromFile(_name: string, id?: string): string {
  return id ?? newId()
}

export function flattenRequests(
  items: PostmanItem[],
  parentPath: string[] = [],
): RequestLeaf[] {
  const leaves: RequestLeaf[] = []
  for (const item of items) {
    const path = [...parentPath, item.name]
    if (item.request) {
      leaves.push({
        id: path.join(' / '),
        name: item.name,
        path,
        item,
      })
    }
    if (item.item?.length) {
      leaves.push(...flattenRequests(item.item, path))
    }
  }
  return leaves
}

function effectiveAuthForItem(
  collection: PostmanCollectionFile,
  item: PostmanItem,
): PostmanAuth | undefined {
  const requestAuth = item.request?.auth
  if (requestAuth && requestAuth.type !== 'inherit') {
    return requestAuth
  }
  if (item.auth && item.auth.type !== 'inherit') {
    return item.auth
  }
  let parent = findParentOf(collection.item, item)
  while (parent) {
    if (parent.auth && parent.auth.type !== 'inherit') {
      return parent.auth
    }
    parent = findParentOf(collection.item, parent)
  }
  return collection.auth
}

function findParentOf(
  items: PostmanItem[],
  target: PostmanItem,
): PostmanItem | undefined {
  for (const item of items) {
    if (item.item?.some((child) => child === target)) return item
    if (item.item) {
      const nested = findParentOf(item.item, target)
      if (nested) return nested
    }
  }
  return undefined
}

function buildUrl(
  request: PostmanRequest,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): string {
  const url = request.url
  if (typeof url === 'string') {
    return substitute(url, env, collectionVars)
  }
  if (url?.raw) {
    return substitute(url.raw, env, collectionVars)
  }
  const host = (url?.host ?? [])
    .map((h) => substitute(h, env, collectionVars))
    .join('.')
  const pathPart = (url?.path ?? [])
    .map((p) => substitute(p, env, collectionVars))
    .join('/')
  const proto = url?.protocol ?? 'https'
  const port = url?.port ? `:${url.port}` : ''
  let base = `${proto}://${host}${port}/${pathPart}`.replace(/([^:]\/)\/+/g, '$1')
  const query = (url?.query ?? []).filter((q) => !q.disabled && q.key)
  if (query.length) {
    const qs = query
      .map(
        (q) =>
          `${encodeURIComponent(q.key)}=${encodeURIComponent(
            substitute(q.value ?? '', env, collectionVars),
          )}`,
      )
      .join('&')
    base += (base.includes('?') ? '&' : '?') + qs
  }
  return base
}

function buildBody(
  request: PostmanRequest,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): { body: string | null; contentType?: string } {
  const body = request.body
  if (!body?.mode) return { body: null }

  switch (body.mode) {
    case 'raw': {
      const raw = substitute(body.raw ?? '', env, collectionVars)
      const lang = body.options?.raw?.language
      const contentType =
        lang === 'json'
          ? 'application/json'
          : lang === 'xml'
            ? 'application/xml'
            : undefined
      return { body: raw, contentType }
    }
    case 'urlencoded': {
      const pairs = (body.urlencoded ?? []).filter((p) => !p.disabled && p.key)
      const encoded = pairs
        .map(
          (p) =>
            `${encodeURIComponent(p.key)}=${encodeURIComponent(
              substitute(p.value ?? '', env, collectionVars),
            )}`,
        )
        .join('&')
      return { body: encoded, contentType: 'application/x-www-form-urlencoded' }
    }
    case 'graphql': {
      const query = substitute(body.graphql?.query ?? '', env, collectionVars)
      let variables: unknown = {}
      const rawVars = body.graphql?.variables?.trim()
      if (rawVars) {
        const substituted = substitute(rawVars, env, collectionVars)
        try {
          variables = JSON.parse(substituted)
        } catch {
          variables = {}
        }
      }
      return {
        body: JSON.stringify({ query, variables }),
        contentType: 'application/json',
      }
    }
    default:
      return { body: substitute(body.raw ?? '', env, collectionVars) || null }
  }
}

const BEARER_PREFIX = /^Bearer\s+/i

/** Remove a leading Bearer scheme so env/collection tokens stay the raw JWT. */
export function stripBearerPrefix(value: string): string {
  return value.trim().replace(BEARER_PREFIX, '')
}

/** Format a token for the HTTP Authorization header (`Bearer <jwt>`). */
export function bearerAuthorizationValue(token: string): string | null {
  const stripped = stripBearerPrefix(token).trim()
  if (!stripped) return null
  return `Bearer ${stripped}`
}

export function authorizationHeaderValue(headers: Record<string, string>): string | undefined {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'authorization')
  return key ? headers[key] : undefined
}

/** Normalize Authorization to a single `Bearer <token>` header (skips Basic). */
export function canonicalizeAuthorizationHeader(headers: Record<string, string>): void {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'authorization')
  if (!key) return
  const raw = headers[key]?.trim() ?? ''
  if (!raw || /^Basic\s+/i.test(raw)) return
  const normalized = bearerAuthorizationValue(raw)
  if (!normalized) return
  if (key !== 'Authorization') delete headers[key]
  headers.Authorization = normalized
}

function bearerTokenFromMap(
  map: Record<string, string>,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): string {
  const template =
    map.token ?? map.access_token ?? map.accessToken ?? map.password ?? ''
  return substitute(template, env, collectionVars)
}

function applyAuthHeaders(
  headers: Record<string, string>,
  effectiveAuth: PostmanAuth | undefined,
  collectionAccessToken: string | undefined,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): void {
  const setBearer = (token: string) => {
    const value = bearerAuthorizationValue(token)
    if (value) headers.Authorization = value
  }

  if (!effectiveAuth) {
    if (collectionAccessToken) setBearer(collectionAccessToken)
    return
  }

  switch (effectiveAuth.type) {
    case 'noauth':
      return
    case 'bearer': {
      const map = authKeyValuesToMap(effectiveAuth.bearer)
      const token = bearerTokenFromMap(map, env, collectionVars)
      setBearer(token)
      return
    }
    case 'basic': {
      const map = authKeyValuesToMap(effectiveAuth.basic)
      const user = substitute(map.username ?? '', env, collectionVars)
      const pass = substitute(map.password ?? '', env, collectionVars)
      const encoded = btoa(`${user}:${pass}`)
      headers['Authorization'] = `Basic ${encoded}`
      return
    }
    case 'oauth2':
      if (collectionAccessToken) setBearer(collectionAccessToken)
      return
    default:
      if (collectionAccessToken) setBearer(collectionAccessToken)
  }
}

export function buildOutgoingRequest(
  stored: StoredCollection,
  leaf: RequestLeaf,
  env: Record<string, string>,
): OutgoingRequest {
  const collection = stored.raw
  const collectionVars = collectionVariablesToMap(collection.variable)
  const request = leaf.item.request!
  const effectiveAuth = effectiveAuthForItem(collection, leaf.item)

  const headers: Record<string, string> = {}
  for (const h of request.header ?? []) {
    if (h.disabled) continue
    if (!h.key) continue
    headers[h.key] = substitute(h.value ?? '', env, collectionVars)
  }

  const { body, contentType } = buildBody(request, env, collectionVars)
  if (contentType && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = contentType
  }

  applyAuthHeaders(
    headers,
    effectiveAuth,
    stored.accessToken,
    env,
    collectionVars,
  )
  canonicalizeAuthorizationHeader(headers)

  const certPath = (env['mtls-cert'] ?? '').trim()
  const keyPath = (env['mtls-key'] ?? '').trim()
  const mtlsEnabled = request.mtls !== false

  return {
    method: (request.method ?? 'GET').toUpperCase(),
    url: buildUrl(request, env, collectionVars),
    headers,
    body: body && body.length > 0 ? body : null,
    ...(certPath && keyPath && mtlsEnabled
      ? { clientCert: { certPath, keyPath } }
      : {}),
  }
}

export function replaceItemAtPath(
  items: PostmanItem[],
  path: string[],
  nextItem: PostmanItem,
): PostmanItem[] {
  if (path.length === 0) return items
  const [head, ...tail] = path
  return items.map((item) => {
    if (item.name !== head) return item
    if (tail.length === 0) return nextItem
    if (!item.item) return item
    return { ...item, item: replaceItemAtPath(item.item, tail, nextItem) }
  })
}

export function parseEnvironmentFile(
  file: import('./types').PostmanEnvironmentFile,
): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const v of file.values) {
    if (v.enabled === false) continue
    vars[v.key] = v.value ?? ''
  }
  return vars
}