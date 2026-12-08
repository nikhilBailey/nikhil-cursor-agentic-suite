import type { PostmanKeyValue } from './types'

const VAR_PATTERN = /\{\{([^}]+)\}\}/g

export function collectionVariablesToMap(
  variables: PostmanKeyValue[] | undefined,
): Record<string, string> {
  const map: Record<string, string> = {}
  if (!variables) return map
  for (const v of variables) {
    if (v.key) map[v.key] = v.value ?? ''
  }
  return map
}

export function resolveDynamic(name: string): string | undefined {
  const trimmed = name.trim()
  if (trimmed === '$randomUUID') {
    return crypto.randomUUID()
  }
  if (trimmed === '$timestamp') {
    return String(Date.now())
  }
  if (trimmed === '$randomInt') {
    return String(Math.floor(Math.random() * 1000))
  }
  return undefined
}

export function substitute(
  template: string,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): string {
  if (typeof template !== 'string') return ''
  return template.replace(VAR_PATTERN, (_, inner: string) => {
    const dynamic = resolveDynamic(inner)
    if (dynamic !== undefined) return dynamic
    if (Object.prototype.hasOwnProperty.call(env, inner)) return env[inner]
    if (Object.prototype.hasOwnProperty.call(collectionVars, inner)) {
      return collectionVars[inner]
    }
    return `{{${inner}}}`
  })
}

export function substituteRecord(
  values: Record<string, string>,
  env: Record<string, string>,
  collectionVars: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(values)) {
    out[k] = substitute(v, env, collectionVars)
  }
  return out
}

function templateText(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

export function authKeyValuesToMap(
  pairs: PostmanKeyValue[] | undefined,
): Record<string, string> {
  const map: Record<string, string> = {}
  if (!pairs) return map
  for (const p of pairs) {
    if (!p.key) continue
    if (p.value == null) {
      map[p.key] = ''
      continue
    }
    const text = templateText(p.value)
    if (text !== undefined) map[p.key] = text
  }
  return map
}