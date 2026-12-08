export type SamlBinding = 'HTTP-Redirect' | 'HTTP-POST' | 'XML'

export interface SamlField {
  label: string
  value: string
}

export interface SamlDecodeResult {
  binding: SamlBinding
  xml: string
  fields: SamlField[]
  relayState: string | null
}

const DECODE_ERROR =
  'Could not decode that value. Paste a SAMLRequest, a redirect URL, or AuthnRequest XML.'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

export async function decodeSamlRequest(input: string): Promise<SamlDecodeResult> {
  const trimmed = input.trim()
  if (!trimmed) throw new Error('Paste a SAML request.')

  const extracted = extractInput(trimmed)
  if (extracted.xml) {
    return finish(extracted.xml, 'XML', extracted.relayState)
  }

  const bytes = decodeBase64(prepareEncoded(extracted.encoded))
  if (bytes.length === 0) throw new Error(DECODE_ERROR)

  const direct = decodeUtf8(bytes).trim()
  if (isXml(direct)) return finish(direct, 'HTTP-POST', extracted.relayState)

  const inflated = await inflateSamlXml(bytes)
  if (!inflated) throw new Error(DECODE_ERROR)
  return finish(inflated, 'HTTP-Redirect', extracted.relayState)
}

function finish(xml: string, binding: SamlBinding, relayState: string | null): SamlDecodeResult {
  const cleaned = xml.replace(/^\uFEFF/, '').trim()
  if (!rootTag(cleaned)) throw new Error('Decoded payload is not XML.')
  return {
    binding,
    xml: prettyXml(cleaned),
    fields: summarize(cleaned, relayState),
    relayState,
  }
}

interface ExtractedInput {
  encoded: string
  xml: string | null
  relayState: string | null
}

function extractInput(input: string): ExtractedInput {
  const htmlPayload = htmlInputValue(input, 'SAMLRequest') ?? htmlInputValue(input, 'SAMLResponse')
  if (htmlPayload) {
    return {
      encoded: htmlPayload,
      xml: null,
      relayState: htmlInputValue(input, 'RelayState'),
    }
  }

  const queryPayload = queryParam(input, 'SAMLRequest') ?? queryParam(input, 'SAMLResponse')
  if (queryPayload) {
    return {
      encoded: queryPayload,
      xml: null,
      relayState: queryParam(input, 'RelayState'),
    }
  }

  if (isXml(input)) {
    return { encoded: '', xml: input, relayState: null }
  }

  return { encoded: input, xml: null, relayState: null }
}

function queryParam(input: string, name: string): string | null {
  const match = input.match(new RegExp(`(?:^|[?&#])${name}=([^&#]*)`, 'i'))
  if (!match?.[1]) return null
  return percentDecode(match[1])
}

function htmlInputValue(html: string, name: string): string | null {
  const tags = html.match(/<input\b[^>]*>/gi)
  if (!tags) return null
  for (const tag of tags) {
    const attrName = htmlAttr(tag, 'name')
    if (!attrName || attrName.toLowerCase() !== name.toLowerCase()) continue
    const value = htmlAttr(tag, 'value')
    return value == null ? null : decodeEntities(value)
  }
  return null
}

function htmlAttr(tag: string, attr: string): string | null {
  const match = tag.match(new RegExp(`\\b${attr}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return match?.[2] ?? match?.[3] ?? match?.[4] ?? null
}

function percentDecode(value: string): string {
  let current = value
  for (let i = 0; i < 2; i++) {
    if (!/%[0-9A-Fa-f]{2}/.test(current)) break
    try {
      const next = decodeURIComponent(current.replace(/\+/g, '%2B'))
      if (next === current) break
      current = next
    } catch {
      break
    }
  }
  return current
}

function prepareEncoded(value: string): string {
  const decoded = /%[0-9A-Fa-f]{2}/.test(value) ? percentDecode(value) : value
  return decoded.replace(/\s+/g, '')
}

function decodeBase64(input: string): Uint8Array {
  const cleaned = input.replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) throw new Error(DECODE_ERROR)
  const padLen = (4 - (cleaned.length % 4)) % 4
  if (padLen === 3) throw new Error(DECODE_ERROR)
  try {
    const binary = atob(cleaned + '='.repeat(padLen))
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff
    return out
  } catch {
    throw new Error(DECODE_ERROR)
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

async function inflateSamlXml(bytes: Uint8Array): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot inflate DEFLATE payloads.')
  }
  // HTTP-Redirect uses raw DEFLATE. Some stacks add a zlib header instead.
  for (const format of ['deflate-raw', 'deflate'] as const) {
    try {
      const text = (await inflate(bytes, format)).replace(/^\uFEFF/, '').trim()
      if (isXml(text) && rootTag(text)) return text
    } catch {
      // Try the other wrapper.
    }
  }
  return null
}

async function inflate(bytes: Uint8Array, format: 'deflate-raw' | 'deflate'): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream(format))
  return new Response(stream).text()
}

function isXml(value: string): boolean {
  return value.replace(/^\uFEFF/, '').trimStart().startsWith('<')
}

function summarize(xml: string, relayState: string | null): SamlField[] {
  const root = rootTag(xml)
  const fields: SamlField[] = []
  const push = (label: string, value: string | null) => {
    if (value) fields.push({ label, value })
  }

  push('Message', root?.name ?? null)
  if (root) {
    push('ID', attr(root.attrs, 'ID'))
    push('Issue instant', attr(root.attrs, 'IssueInstant'))
    push('Issuer', elementText(xml, 'Issuer'))
    push('Destination', attr(root.attrs, 'Destination'))
    push('ACS URL', attr(root.attrs, 'AssertionConsumerServiceURL'))
    push('Protocol binding', attr(root.attrs, 'ProtocolBinding'))
    const nameIdPolicy = elementAttrs(xml, 'NameIDPolicy')
    if (nameIdPolicy) push('NameID format', attr(nameIdPolicy, 'Format'))
    push('Version', attr(root.attrs, 'Version'))
  }
  push('RelayState', relayState)
  return fields
}

function rootTag(xml: string): { name: string; attrs: string } | null {
  const match = xml.match(/<(?![?/])(?:[A-Za-z0-9_.-]+:)?([A-Za-z0-9_.-]+)\b([^>]*)>/)
  if (!match?.[1]) return null
  return { name: match[1], attrs: match[2] ?? '' }
}

function elementText(xml: string, localName: string): string | null {
  const match = xml.match(
    new RegExp(
      `<(?:[A-Za-z0-9_.-]+:)?${localName}\\b[^>]*>([^<]*)</(?:[A-Za-z0-9_.-]+:)?${localName}>`,
      'i',
    ),
  )
  if (!match?.[1]) return null
  const text = decodeEntities(match[1].trim())
  return text || null
}

function elementAttrs(xml: string, localName: string): string | null {
  const match = xml.match(new RegExp(`<(?:[A-Za-z0-9_.-]+:)?${localName}\\b([^>]*)>`, 'i'))
  return match?.[1] ?? null
}

function attr(attrs: string, name: string): string | null {
  const match = attrs.match(
    new RegExp(`(?:^|\\s)(?:[A-Za-z0-9_.-]+:)?${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'),
  )
  const value = match?.[2] ?? match?.[3]
  return value == null ? null : decodeEntities(value)
}

function decodeEntities(value: string): string {
  return value.replace(/&([a-z]+);/g, (all, name: string) => ENTITIES[name] ?? all)
}

function prettyXml(xml: string): string {
  const parts = xml
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/>\s*</g, '><')
    .split(/(<[^>]+>)/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

  const lines: string[] = []
  let depth = 0
  for (const part of parts) {
    if (!part.startsWith('<')) {
      if (lines.length > 0) lines[lines.length - 1] += part
      else lines.push(part)
      continue
    }

    if (part.startsWith('</')) {
      depth = Math.max(depth - 1, 0)
      const closeName = tagName(part)
      const previous = lines[lines.length - 1]
      if (
        previous &&
        closeName &&
        tagName(previous.trim()) === closeName &&
        !previous.includes('</')
      ) {
        lines[lines.length - 1] = `${previous}${part}`
        continue
      }
      lines.push(`${'  '.repeat(depth)}${part}`)
      continue
    }

    lines.push(`${'  '.repeat(depth)}${part}`)
    if (!part.startsWith('<?') && !part.startsWith('<!') && !part.endsWith('/>')) {
      depth += 1
    }
  }
  return lines.join('\n')
}

function tagName(tag: string): string | null {
  return tag.match(/^<\/?([A-Za-z0-9_.:-]+)/)?.[1] ?? null
}
