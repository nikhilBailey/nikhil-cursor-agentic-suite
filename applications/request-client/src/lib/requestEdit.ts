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

export function parseHeaderText(text: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const splitAt = line.indexOf(':')
    if (splitAt <= 0) {
      throw new Error(`Header must look like Name: value (${line.trim()})`)
    }
    const name = line.slice(0, splitAt).trim()
    const value = line.slice(splitAt + 1).trim()
    if (!name) {
      throw new Error(`Header must look like Name: value (${line.trim()})`)
    }
    headers[name] = value
  }
  return headers
}
