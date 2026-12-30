import { describe, expect, it } from 'vitest'
import {
  authorizationsForApplicationGroup,
  filterByGroup,
  filterTestUserFolders,
  pickAuthorizationId,
  pickDefaultId,
  unassignedNames,
  type SuiteGroupConfig,
} from './groups'

const groups: SuiteGroupConfig[] = [
  {
    id: 'catalog',
    name: 'Catalog',
    collections: ['Catalog'],
    environments: ['Catalog QA'],
    testUserFolders: ['Stage'],
  },
]

describe('filterByGroup', () => {
  it('keeps only names listed on the group', () => {
    const items = [
      { id: '1', name: 'Catalog' },
      { id: '2', name: 'Other' },
    ]
    expect(filterByGroup(items, ['Catalog']).map((i) => i.name)).toEqual(['Catalog'])
  })

  it('matches authorization names case-insensitively', () => {
    const items = [{ id: 'a', name: 'Stage' }]
    expect(filterByGroup(items, ['stage']).map((i) => i.name)).toEqual(['Stage'])
  })

  it('returns empty when the allow list is empty', () => {
    expect(filterByGroup([{ id: '1', name: 'Catalog' }], [])).toEqual([])
  })
})

describe('pickAuthorizationId', () => {
  const items = [
    { id: 'a', name: 'STAGE' },
    { id: 'b', name: 'Portal QA' },
  ]

  it('prefers the mapped authorization name when provided', () => {
    expect(
      pickAuthorizationId(items, {
        preferredId: 'b',
        mappedAuthorizationName: 'STAGE',
      }),
    ).toBe('a')
  })

  it('falls back to the stored id when no mapped name matches', () => {
    expect(
      pickAuthorizationId(items, {
        preferredId: 'b',
        mappedAuthorizationName: 'Missing',
      }),
    ).toBe('b')
  })

  it('ignores a stored id outside the group allow list when visible items exist', () => {
    expect(
      pickAuthorizationId([items[0]!], {
        preferredId: 'c',
        allItems: [...items, { id: 'c', name: 'Custom QA' }],
      }),
    ).toBe('a')
  })

  it('resolves a collection mapping against the full catalog', () => {
    expect(
      pickAuthorizationId([], {
        mappedAuthorizationName: 'Custom QA',
        allItems: [{ id: 'c', name: 'Custom QA' }],
      }),
    ).toBe('c')
  })
})

describe('pickDefaultId', () => {
  it('prefers the current selection when it is still visible', () => {
    const items = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ]
    expect(pickDefaultId(items, 'b')).toBe('b')
  })

  it('falls back to the first item', () => {
    const items = [{ id: 'a', name: 'A' }]
    expect(pickDefaultId(items, 'missing')).toBe('a')
  })

  it('returns null when nothing is visible', () => {
    expect(pickDefaultId([], 'any')).toBeNull()
  })
})

describe('unassignedNames', () => {
  it('lists collections not in any group', () => {
    const collections = [
      { id: '1', name: 'Catalog' },
      { id: '2', name: 'Other' },
    ]
    expect(unassignedNames(collections, groups, 'collections')).toEqual(['Other'])
  })
})

describe('authorizationsForApplicationGroup', () => {
  const catalog = [
    { id: 'a', name: 'App QA' },
    { id: 'b', name: 'Portal QA' },
    { id: 'c', name: 'Custom draft' },
  ]
  const appGroups: SuiteGroupConfig[] = [
    {
      id: 'catalog',
      name: 'Catalog',
      collections: [],
      environments: [],
      authorizations: ['App QA'],
    },
    {
      id: 'identity',
      name: 'Example Identity',
      collections: [],
      environments: [],
      authorizations: ['Portal QA'],
    },
  ]

  it('shows group-listed configs plus unassigned saves', () => {
    const catalogGroup = appGroups[0]!
    expect(
      authorizationsForApplicationGroup(catalog, appGroups, catalogGroup).map((a) => a.name),
    ).toEqual(['App QA', 'Custom draft'])
    const identity = appGroups[1]!
    expect(authorizationsForApplicationGroup(catalog, appGroups, identity).map((a) => a.name)).toEqual([
      'Portal QA',
      'Custom draft',
    ])
  })
})

describe('filterTestUserFolders', () => {
  it('shows all folders when testUserFolders is omitted or empty', () => {
    const folders = [{ name: 'QA', users: [] }]
    expect(filterTestUserFolders(folders, undefined)).toEqual(folders)
    expect(filterTestUserFolders(folders, [])).toEqual(folders)
  })

  it('filters to configured folder names', () => {
    const folders = [
      { name: 'Stage', users: [] },
      { name: 'QA', users: [] },
    ]
    expect(filterTestUserFolders(folders, ['Stage']).map((f) => f.name)).toEqual(['Stage'])
  })
})