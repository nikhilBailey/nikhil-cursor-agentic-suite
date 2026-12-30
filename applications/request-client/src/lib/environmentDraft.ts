const SECRET_KEY_RE = /(secret|token|password|client-secret)/i

export function isSecretEnvironmentKey(key: string): boolean {
  return SECRET_KEY_RE.test(key)
}

export function environmentRecordsEqual(
  saved: Record<string, string>,
  draft: Record<string, string>,
): boolean {
  const savedKeys = Object.keys(saved)
  const draftKeys = Object.keys(draft)
  if (savedKeys.length !== draftKeys.length) return false
  return savedKeys.every((key) => saved[key] === draft[key])
}

export function isEnvironmentDraftDirty(
  saved: Record<string, string>,
  draft: Record<string, string> | null,
): boolean {
  return draft !== null && !environmentRecordsEqual(saved, draft)
}

/** User-visible error when naming a new environment variable, or null if valid. */
export function environmentVariableKeyError(
  key: string,
  existingKeys: string[],
): string | null {
  const trimmed = key.trim()
  if (!trimmed) return 'Enter a variable name.'
  if (existingKeys.includes(trimmed)) return `“${trimmed}” already exists.`
  return null
}
