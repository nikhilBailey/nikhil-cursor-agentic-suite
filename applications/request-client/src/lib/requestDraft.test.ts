import { describe, expect, it } from 'vitest'
import {
  isRequestDraftDirty,
  requestFieldsEqual,
  savedRequestFields,
} from './requestDraft'
import type { PostmanItem } from './types'

const item: PostmanItem = {
  name: 'Sample',
  sourceFile: 'collections/demo/sample.request.yaml',
  request: {
    method: 'GET',
    url: '{{host}}/path',
    header: [{ key: 'Accept', value: 'application/json', type: 'text' }],
    body: { mode: 'raw', raw: '{"ok":true}' },
  },
}

describe('requestDraft', () => {
  it('reads stored request fields from the item', () => {
    expect(savedRequestFields(item)).toEqual({
      method: 'GET',
      url: '{{host}}/path',
      headersText: 'Accept: application/json',
      body: '{"ok":true}',
    })
  })

  it('detects dirty drafts', () => {
    const saved = savedRequestFields(item)!
    expect(isRequestDraftDirty(saved, null)).toBe(false)
    expect(
      isRequestDraftDirty(saved, { ...saved, method: 'POST' }),
    ).toBe(true)
    expect(requestFieldsEqual(saved, { ...saved })).toBe(true)
  })
})