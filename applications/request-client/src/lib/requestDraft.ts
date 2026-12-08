import { headersToText } from './requestEdit'
import type { PostmanItem, PostmanKeyValue } from './types'

export interface RequestDraftFields {
  method: string
  url: string
  headersText: string
  body: string
}

export function requestFieldsEqual(a: RequestDraftFields, b: RequestDraftFields): boolean {
  return (
    a.method === b.method &&
    a.url === b.url &&
    a.headersText === b.headersText &&
    a.body === b.body
  )
}

export function isRequestDraftDirty(
  saved: RequestDraftFields,
  draft: RequestDraftFields | null,
): boolean {
  if (draft === null) return false
  return !requestFieldsEqual(saved, draft)
}

export function savedRequestFields(item: PostmanItem): RequestDraftFields | null {
  const request = item.request
  if (!request) return null
  const url =
    typeof request.url === 'string' ? request.url : (request.url?.raw ?? '').trimEnd()
  const headerLines: PostmanKeyValue[] = []
  for (const header of request.header ?? []) {
    if (header.disabled || !header.key) continue
    headerLines.push(header)
  }
  return {
    method: (request.method ?? 'GET').toUpperCase(),
    url,
    headersText: headersToText(
      Object.fromEntries(headerLines.map((h) => [h.key, h.value ?? ''])),
    ),
    body: request.body?.raw ?? '',
  }
}

export function applyRequestFieldsToItem(
  item: PostmanItem,
  fields: RequestDraftFields,
  parsedHeaders: Record<string, string>,
): PostmanItem {
  const existing = item.request
  if (!existing) return item
  const byKey = new Map((existing.header ?? []).map((h) => [h.key, h]))
  const header: PostmanKeyValue[] = Object.entries(parsedHeaders).map(([key, value]) => {
    const prev = byKey.get(key)
    return {
      key,
      value,
      type: prev?.type ?? 'text',
      ...(prev?.disabled ? { disabled: prev.disabled } : {}),
      ...(prev?.description ? { description: prev.description } : {}),
    }
  })
  const trimmedBody = fields.body
  return {
    ...item,
    request: {
      ...existing,
      method: fields.method.toUpperCase(),
      url: fields.url,
      header,
      body: trimmedBody
        ? {
            mode: 'raw',
            raw: trimmedBody,
            ...(existing.body?.options ? { options: existing.body.options } : {}),
          }
        : undefined,
    },
  }
}