import type { StoredCollection, StoredEnvironment } from './types'

const COLLECTIONS_KEY = 'request-client-collections'
const ENVIRONMENTS_KEY = 'request-client-environments'
const ACTIVE_COLLECTION_KEY = 'request-client-active-collection-id'
const ACTIVE_ENVIRONMENT_KEY = 'request-client-active-environment-id'
const COLLECTION_TOKENS_KEY = 'request-client-collection-tokens'
const ENV_OVERRIDES_KEY = 'request-client-env-overrides'
const ENV_MTIMES_KEY = 'request-client-env-mtimes'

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