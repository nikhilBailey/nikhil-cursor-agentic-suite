export interface SuiteGroupConfig {
  id: string
  name: string
  collections: string[]
  environments: string[]
  testUserFolders?: string[]
  /** Saved authorization names shown on the Authorize tab for this application. */
  authorizations?: string[]
  /** Default authorization when switching collections within this application. */
  collectionAuthorizations?: Record<string, string>
}

export interface NamedItem {
  id: string
  name: string
}

function normalizedNameKey(name: string): string {
  return name.trim().toLowerCase()
}

export function findByDisplayName<T extends NamedItem>(
  items: T[],
  displayName: string,
): T | undefined {
  const key = normalizedNameKey(displayName)
  return items.find((item) => normalizedNameKey(item.name) === key)
}

export function filterByGroup<T extends NamedItem>(
  items: T[],
  allowedNames: string[],
): T[] {
  if (allowedNames.length === 0) return []
  const allowed = new Set(allowedNames.map(normalizedNameKey))
  return items.filter((item) => allowed.has(normalizedNameKey(item.name)))
}

/** Group ids whose allow list includes this authorization display name. */
export function groupsClaimingAuthorizationName(
  authName: string,
  groups: SuiteGroupConfig[],
): string[] {
  const key = normalizedNameKey(authName)
  const ids: string[] = []
  for (const group of groups) {
    const claimed = (group.authorizations ?? []).some(
      (name) => normalizedNameKey(name) === key,
    )
    if (claimed) ids.push(group.id)
  }
  return ids
}

/**
 * Authorize tab list for the active application: entries assigned to this group,
 * plus any saved configuration not assigned to a group yet (user-created).
 */
export function authorizationsForApplicationGroup(
  catalog: NamedItem[],
  groups: SuiteGroupConfig[],
  activeGroup: SuiteGroupConfig | null,
): NamedItem[] {
  if (!activeGroup?.authorizations?.length) {
    return [...catalog].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }

  const visible = catalog.filter((auth) => {
    const owners = groupsClaimingAuthorizationName(auth.name, groups)
    if (owners.length === 0) return true
    return owners.includes(activeGroup.id)
  })

  const order = activeGroup.authorizations
  return visible.sort((a, b) => {
    const rank = (name: string): number => {
      const index = order.findIndex((entry) => normalizedNameKey(entry) === normalizedNameKey(name))
      return index === -1 ? order.length + 1 : index
    }
    const diff = rank(a.name) - rank(b.name)
    if (diff !== 0) return diff
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
  })
}

export function filterTestUserFolders<T extends { name: string }>(
  folders: T[],
  allowedNames: string[] | undefined,
): T[] {
  if (!allowedNames || allowedNames.length === 0) return folders
  const allowed = new Set(allowedNames)
  return folders.filter((folder) => allowed.has(folder.name))
}

export function pickDefaultId<T extends NamedItem>(
  items: T[],
  preferredId: string | null | undefined,
): string | null {
  if (items.length === 0) return null
  if (preferredId && items.some((item) => item.id === preferredId)) {
    return preferredId
  }
  return items[0]?.id ?? null
}

export function pickAuthorizationId(
  items: NamedItem[],
  options: {
    preferredId?: string | null
    mappedAuthorizationName?: string | null
    /** Full catalog for collection defaults when the group filter is temporarily empty. */
    allItems?: NamedItem[]
  },
): string | null {
  const catalog = options.allItems ?? items
  const mappedName = options.mappedAuthorizationName?.trim()
  if (mappedName) {
    const mapped =
      findByDisplayName(items, mappedName) ?? findByDisplayName(catalog, mappedName)
    if (mapped) return mapped.id
  }
  const preferredId = options.preferredId
  if (preferredId && items.some((item) => item.id === preferredId)) {
    return preferredId
  }
  if (items.length === 0) {
    if (preferredId && catalog.some((item) => item.id === preferredId)) {
      return preferredId
    }
    return null
  }
  return pickDefaultId(items, preferredId)
}

export function unassignedNames(
  items: NamedItem[],
  groups: SuiteGroupConfig[],
  field: 'collections' | 'environments',
): string[] {
  const assigned = new Set<string>()
  for (const group of groups) {
    for (const name of group[field]) assigned.add(name)
  }
  return items.map((item) => item.name).filter((name) => !assigned.has(name))
}