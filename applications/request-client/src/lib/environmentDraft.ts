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
