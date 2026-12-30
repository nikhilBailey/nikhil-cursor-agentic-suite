import type { StoredCollection, StoredEnvironment } from './types'

const COLLECTIONS_KEY = 'request-client-collections'
const ENVIRONMENTS_KEY = 'request-client-environments'
const ACTIVE_COLLECTION_KEY = 'request-client-active-collection-id'
const ACTIVE_ENVIRONMENT_KEY = 'request-client-active-environment-id'
const ACTIVE_ENVIRONMENT_BY_SCOPE_KEY = 'request-client-active-environment-by-scope'
const COLLECTION_TOKENS_KEY = 'request-client-collection-tokens'
const ENV_OVERRIDES_KEY = 'request-client-env-overrides'
const ENV_MTIMES_KEY = 'request-client-env-mtimes'
const ACTIVE_GROUP_BY_SUITE_KEY = 'request-client-active-group-by-suite'
const ACTIVE_AUTHORIZATION_BY_SUITE_KEY = 'request-client-active-authorization-by-suite'

export function loadCollections(): StoredCollection[] {
  try {
    const raw = localStorage.getItem(COLLECTIONS_KEY)
    if (!raw) return []
    return JSON.parse(raw) as StoredCollection[]
  } catch {
    return []
  }
}

export function saveCollections(collections: StoredCollection[]): void {
  localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(collections))
}

export function loadEnvironments(): StoredEnvironment[] {
  try {
    const raw = localStorage.getItem(ENVIRONMENTS_KEY)
    if (!raw) return []
    return JSON.parse(raw) as StoredEnvironment[]
  } catch {
    return []
  }
}

export function saveEnvironments(environments: StoredEnvironment[]): void {
  localStorage.setItem(ENVIRONMENTS_KEY, JSON.stringify(environments))
}

export function loadActiveCollectionId(): string | null {
  return localStorage.getItem(ACTIVE_COLLECTION_KEY)
}

export function saveActiveCollectionId(id: string | null): void {
  if (id) localStorage.setItem(ACTIVE_COLLECTION_KEY, id)
  else localStorage.removeItem(ACTIVE_COLLECTION_KEY)
}

export function loadActiveEnvironmentId(): string | null {
  return localStorage.getItem(ACTIVE_ENVIRONMENT_KEY)
}

export function saveActiveEnvironmentId(id: string | null): void {
  if (id) localStorage.setItem(ACTIVE_ENVIRONMENT_KEY, id)
  else localStorage.removeItem(ACTIVE_ENVIRONMENT_KEY)
}

export function environmentScopeKey(
  suitePath: string | null,
  groupId: string | null,
): string {
  if (!suitePath) return 'import'
  return `${suitePath}\u001f${groupId ?? ''}`
}

function loadActiveEnvironmentByScope(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ACTIVE_ENVIRONMENT_BY_SCOPE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return {}
  }
}

export function saveActiveEnvironmentIdForScope(
  suitePath: string | null,
  groupId: string | null,
  id: string | null,
): void {
  const scope = environmentScopeKey(suitePath, groupId)
  const map = loadActiveEnvironmentByScope()
  if (id) map[scope] = id
  else delete map[scope]
  localStorage.setItem(ACTIVE_ENVIRONMENT_BY_SCOPE_KEY, JSON.stringify(map))
}

export function loadActiveEnvironmentIdForScope(
  suitePath: string | null,
  groupId: string | null,
): string | null {
  return loadActiveEnvironmentByScope()[environmentScopeKey(suitePath, groupId)] ?? null
}

export function loadCollectionTokens(): Record<string, string> {
  try {
    const raw = localStorage.getItem(COLLECTION_TOKENS_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return {}
  }
}

export function saveCollectionTokens(tokens: Record<string, string>): void {
  localStorage.setItem(COLLECTION_TOKENS_KEY, JSON.stringify(tokens))
}

export function loadEnvOverrides(): Record<string, Record<string, string>> {
  try {
    const raw = localStorage.getItem(ENV_OVERRIDES_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, Record<string, string>>
  } catch {
    return {}
  }
}

export function saveEnvOverrides(
  overrides: Record<string, Record<string, string>>,
): void {
  localStorage.setItem(ENV_OVERRIDES_KEY, JSON.stringify(overrides))
}

export function loadEnvMtimes(): Record<string, number> {
  try {
    const raw = localStorage.getItem(ENV_MTIMES_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, number>
  } catch {
    return {}
  }
}

export function saveEnvMtimes(mtimes: Record<string, number>): void {
  localStorage.setItem(ENV_MTIMES_KEY, JSON.stringify(mtimes))
}

export function loadActiveGroupBySuite(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ACTIVE_GROUP_BY_SUITE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return {}
  }
}

export function saveActiveGroupIdForSuite(
  suitePath: string | null,
  groupId: string | null,
): void {
  if (!suitePath) return
  const map = loadActiveGroupBySuite()
  if (groupId) map[suitePath] = groupId
  else delete map[suitePath]
  localStorage.setItem(ACTIVE_GROUP_BY_SUITE_KEY, JSON.stringify(map))
}

export function loadActiveGroupIdForSuite(suitePath: string | null): string | null {
  if (!suitePath) return null
  return loadActiveGroupBySuite()[suitePath] ?? null
}

function loadActiveAuthorizationBySuite(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ACTIVE_AUTHORIZATION_BY_SUITE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return {}
  }
}

export function saveActiveAuthorizationIdForSuite(
  suitePath: string | null,
  authorizationId: string | null,
): void {
  if (!suitePath) return
  const map = loadActiveAuthorizationBySuite()
  if (authorizationId) map[suitePath] = authorizationId
  else delete map[suitePath]
  localStorage.setItem(ACTIVE_AUTHORIZATION_BY_SUITE_KEY, JSON.stringify(map))
}

export function loadActiveAuthorizationIdForSuite(suitePath: string | null): string | null {
  if (!suitePath) return null
  return loadActiveAuthorizationBySuite()[suitePath] ?? null
}

const ACTIVE_AUTHORIZATION_BY_SCOPE_KEY = 'request-client-active-authorization-by-scope'

function loadActiveAuthorizationByScope(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ACTIVE_AUTHORIZATION_BY_SCOPE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return {}
  }
}

export function saveActiveAuthorizationIdForScope(
  suitePath: string | null,
  groupId: string | null,
  id: string | null,
): void {
  const scope = environmentScopeKey(suitePath, groupId)
  const map = loadActiveAuthorizationByScope()
  if (id) map[scope] = id
  else delete map[scope]
  localStorage.setItem(ACTIVE_AUTHORIZATION_BY_SCOPE_KEY, JSON.stringify(map))
}

export function loadActiveAuthorizationIdForScope(
  suitePath: string | null,
  groupId: string | null,
): string | null {
  return loadActiveAuthorizationByScope()[environmentScopeKey(suitePath, groupId)] ?? null
}