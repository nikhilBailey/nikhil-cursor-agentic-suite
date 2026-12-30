const COLLECTION_TREE_STATE_KEY = 'request-client-collection-tree-state'

export function folderPathId(path: string[]): string {
  return path.join(' / ')
}

function loadAllCollectionTreeState(): Record<string, Record<string, boolean>> {
  try {
    const raw = localStorage.getItem(COLLECTION_TREE_STATE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, Record<string, boolean>>
  } catch {
    return {}
  }
}

export function loadCollectionTreeFolderState(
  collectionId: string,
): Record<string, boolean> {
  return loadAllCollectionTreeState()[collectionId] ?? {}
}

export function saveCollectionTreeFolderState(
  collectionId: string,
  folders: Record<string, boolean>,
): void {
  const all = loadAllCollectionTreeState()
  if (Object.keys(folders).length === 0) delete all[collectionId]
  else all[collectionId] = folders
  localStorage.setItem(COLLECTION_TREE_STATE_KEY, JSON.stringify(all))
}