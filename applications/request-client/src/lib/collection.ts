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

function applyAuthHeaders(
  headers: Record<string, string>,
  effectiveAuth: PostmanAuth | undefined,
  collectionAccessToken: string | undefined,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): void {
  if (!effectiveAuth) {
    if (collectionAccessToken) {
      headers['Authorization'] = `Bearer ${collectionAccessToken}`
    }
    return
  }

  switch (effectiveAuth.type) {
    case 'noauth':
      return
    case 'bearer': {
      const map = authKeyValuesToMap(effectiveAuth.bearer)
      const token = substitute(map.token ?? '', env, collectionVars)
      if (token) headers['Authorization'] = `Bearer ${token}`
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
      if (collectionAccessToken) {
        headers['Authorization'] = `Bearer ${collectionAccessToken}`
      }
      return
    default:
      if (collectionAccessToken) {
        headers['Authorization'] = `Bearer ${collectionAccessToken}`
      }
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

  const certPath = (env['mtls-cert'] ?? '').trim()
  const keyPath = (env['mtls-key'] ?? '').trim()

  return {
    method: (request.method ?? 'GET').toUpperCase(),
    url: buildUrl(request, env, collectionVars),
    headers,
    body: body && body.length > 0 ? body : null,
    ...(certPath && keyPath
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