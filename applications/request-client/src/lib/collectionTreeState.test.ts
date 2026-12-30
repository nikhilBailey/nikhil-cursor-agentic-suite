import { describe, expect, it, beforeEach, vi } from 'vitest'
import {
  folderPathId,
  loadCollectionTreeFolderState,
  saveCollectionTreeFolderState,
} from './collectionTreeState'

describe('collectionTreeState', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => store.clear(),
    })
  })

  it('uses the same path encoding as request ids', () => {
    expect(folderPathId(['Example QA', 'Portal QA'])).toBe('Example QA / Portal QA')
  })

  it('persists folder open state per collection', () => {
    const path = folderPathId(['Catalog', 'Users'])
    saveCollectionTreeFolderState('collection:catalog', { [path]: false })
    expect(loadCollectionTreeFolderState('collection:catalog')[path]).toBe(false)
    expect(loadCollectionTreeFolderState('collection:other')).toEqual({})
  })
})