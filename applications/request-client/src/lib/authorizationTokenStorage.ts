import type { AuthorizationGrant } from './authorization'

export interface AuthorizationTokenTargets {
  /** Environment variable keys this configuration owns for token storage. */
  envKeys: string[]
  /** Whether OAuth tokens are also stored on the active collection (localStorage). */
  usesCollectionToken: boolean
  /** Optional extra env key written on authorize for client-credentials defaults. */
  mirrorEnvKey?: string
}

export function authorizationTokenTargets(
  grant: AuthorizationGrant,
  tokenEnvKey?: string,
): AuthorizationTokenTargets {
  const key = tokenEnvKey?.trim()
  if (key) {
    return { envKeys: [key], usesCollectionToken: false }
  }
  if (grant === 'authorization_code') {
    return { envKeys: [], usesCollectionToken: true }
  }
  return {
    envKeys: ['access-token'],
    usesCollectionToken: true,
    mirrorEnvKey: 'access-token',
  }
}

export function readAuthorizationTokenPreview(
  targets: AuthorizationTokenTargets,
  env: Record<string, string>,
  collectionToken: string | undefined,
): string | null {
  for (const key of targets.envKeys) {
    const value = env[key]?.trim()
    if (value) return value
  }
  if (targets.usesCollectionToken) {
    const fromCollection = collectionToken?.trim()
    if (fromCollection) return fromCollection
  }
  return null
}

export function authorizationTokenClearPatches(
  targets: AuthorizationTokenTargets,
): Record<string, string> {
  const patches: Record<string, string> = {}
  for (const key of targets.envKeys) {
    patches[key] = ''
  }
  if (targets.mirrorEnvKey && !targets.envKeys.includes(targets.mirrorEnvKey)) {
    patches[targets.mirrorEnvKey] = ''
  }
  return patches
}
