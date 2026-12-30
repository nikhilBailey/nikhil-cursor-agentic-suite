import type { OutgoingRequest } from './types'

export function headersToText(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n')
}

export function headersForSend(
  resolvedHeaders: Record<string, string>,
  editedHeaders: Record<string, string>,
): Record<string, string> {
  return { ...resolvedHeaders, ...editedHeaders }
}

/** Apply the editor's header and body text onto a resolved request, with `{{var}}` filled in. */
export function outgoingFromEditor(
  resolved: OutgoingRequest,
  fields: { method: string; url: string; headersText: string; body: string },
  substituteText: (value: string) => string,
): OutgoingRequest {
  const edited: Record<string, string> = {}
  for (const [name, value] of Object.entries(parseHeaderText(fields.headersText))) {
    edited[name] = substituteText(value)
  }
  const body = substituteText(fields.body)
  return {
    ...resolved,
    method: fields.method,
    url: substituteText(fields.url),
    headers: headersForSend(resolved.headers, edited),
    body: body.length > 0 ? body : null,
  }
}

const AUTHORIZATION_BEARER_LINE =
  /^Authorization\s+Bearer\s+(\S.*?)\s*$/i

export function parseHeaderText(text: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const bearerLine = AUTHORIZATION_BEARER_LINE.exec(trimmed)
    if (bearerLine) {
      headers.Authorization = `Bearer ${bearerLine[1].trim()}`
      continue
    }
    const splitAt = line.indexOf(':')
    if (splitAt <= 0) {
      throw new Error(`Header must look like Name: value (${trimmed})`)
    }
    const name = line.slice(0, splitAt).trim()
    const value = line.slice(splitAt + 1).trim()
    if (!name) {
      throw new Error(`Header must look like Name: value (${trimmed})`)
    }
    if (name.toLowerCase() === 'authorization bearer') {
      throw new Error(
        'Use Authorization: Bearer <token> with a colon after Authorization, not Authorization Bearer: …',
      )
    }
    headers[name] = value
  }
  return headers
}
