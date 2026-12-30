import type { ProxyResponse, ScriptRunResult } from './types'

function runExecLines(exec: string[], pm: unknown): void {
  const script = exec.join('\n')
  const fn = new Function('pm', script)
  fn(pm)
}

function expectChain(actual: unknown) {
  return {
    not: {
      empty: () => {
        if (
          actual === '' ||
          actual === null ||
          actual === undefined ||
          (Array.isArray(actual) && actual.length === 0)
        ) {
          throw new Error('expected value to be non-empty')
        }
      },
    },
  }
}

function createPmExpect(actual: unknown, ...messageParts: unknown[]) {
  const prefix =
    typeof messageParts[0] === 'string' && messageParts[0]
      ? `${messageParts[0]}: `
      : ''
  const fail = (detail: string) => {
    throw new Error(`${prefix}${detail}`)
  }
  return {
    to: {
      eql: (expected: unknown) => {
        if (actual !== expected) {
          fail(`expected ${String(expected)} but got ${String(actual)}`)
        }
      },
      be: {
        a: (typeName: string) => {
          const t = typeof actual
          if (typeName === 'string' && t !== 'string') {
            fail(`expected string but got ${t}`)
          }
          if (typeName === 'number' && t !== 'number') {
            fail(`expected number but got ${t}`)
          }
          return {
            and: expectChain(actual),
          }
        },
        ok: () => {
          if (!actual) fail('expected value to be truthy')
        },
        true: () => {
          if (actual !== true) fail(`expected true but got ${String(actual)}`)
        },
        oneOf: (expected: unknown[]) => {
          if (!expected.includes(actual)) {
            fail(`expected one of ${expected.join(', ')} but got ${String(actual)}`)
          }
        },
        an: (typeName: string) => {
          if (typeName === 'array' && !Array.isArray(actual)) {
            fail(`expected array but got ${typeof actual}`)
          }
          return {
            and: expectChain(actual),
          }
        },
      },
    },
    and: expectChain(actual),
    have: {
      property: (name: string) => {
        if (
          actual === null ||
          actual === undefined ||
          typeof actual !== 'object' ||
          !(name in (actual as object))
        ) {
          fail(`expected property ${name}`)
        }
      },
    },
  }
}

export interface PrerequestRunResult {
  envPatches: Record<string, string>
  headerPatches: Record<string, string>
}

export function runPrerequestScripts(
  execLines: string[] | undefined,
  initialEnv: Record<string, string>,
): PrerequestRunResult {
  const envPatches: Record<string, string> = { ...initialEnv }
  const headerPatches: Record<string, string> = {}

  if (!execLines?.length) {
    return { envPatches, headerPatches }
  }

  const pm = {
    environment: {
      get: (key: string) => envPatches[key],
      set: (key: string, value: string) => {
        envPatches[key] = value
      },
    },
    request: {
      headers: {
        upsert: ({ key, value }: { key: string; value: string }) => {
          headerPatches[key] = value
        },
      },
    },
    expect: createPmExpect,
  }

  runExecLines(execLines, pm)
  return { envPatches, headerPatches }
}

export function collectPrerequestScripts(
  itemEvents: import('./types').PostmanEvent[] | undefined,
  collectionEvents: import('./types').PostmanEvent[] | undefined,
): string[] {
  const lines: string[] = []
  for (const source of [collectionEvents, itemEvents]) {
    if (!source) continue
    for (const ev of source) {
      if (ev.listen !== 'prerequest') continue
      const exec = ev.script?.exec
      if (!exec) continue
      if (Array.isArray(exec)) lines.push(...exec)
      else lines.push(exec)
    }
  }
  return lines
}

export function assertNoEmptyUrlPathSegments(url: string): void {
  let path = url.replace(/^https?:\/\/[^/?#]+/, '')
  const queryOrHash = path.search(/[?#]/)
  if (queryOrHash >= 0) path = path.slice(0, queryOrHash)
  if (path.includes('//')) {
    throw new Error(
      `Request URL has an empty path segment (${url}). Set missing environment variables (for example user-id) on the Environment tab and save.`,
    )
  }
}

export function runTestScripts(
  execLines: string[] | undefined,
  response: ProxyResponse,
  initialEnv: Record<string, string>,
): ScriptRunResult {
  const envPatches: Record<string, string> = { ...initialEnv }
  const tests: ScriptRunResult['tests'] = []

  if (!execLines?.length) {
    return { tests, envPatches }
  }

  const responseWrapper = {
    code: response.status,
    text: () => response.body,
    json: () => JSON.parse(response.body),
    to: {
      have: {
        status: (expected: number) => {
          if (response.status !== expected) {
            throw new Error(`expected status ${expected} but got ${response.status}`)
          }
        },
      },
    },
  }

  const pm = {
    environment: {
      get: (key: string) => envPatches[key],
      set: (key: string, value: string) => {
        envPatches[key] = value
      },
    },
    response: responseWrapper,
    test: (name: string, fn: () => void) => {
      try {
        fn()
        tests.push({ name, passed: true })
      } catch (e) {
        tests.push({
          name,
          passed: false,
          error: e instanceof Error ? e.message : String(e),
        })
      }
    },
    expect: createPmExpect,
  }

  try {
    runExecLines(execLines, pm)
  } catch (e) {
    tests.push({
      name: 'script',
      passed: false,
      error: e instanceof Error ? e.message : String(e),
    })
  }

  return { tests, envPatches }
}

export function collectTestScripts(
  itemEvents: import('./types').PostmanEvent[] | undefined,
  collectionEvents: import('./types').PostmanEvent[] | undefined,
): string[] {
  const lines: string[] = []
  for (const source of [collectionEvents, itemEvents]) {
    if (!source) continue
    for (const ev of source) {
      if (ev.listen !== 'test') continue
      const exec = ev.script?.exec
      if (!exec) continue
      if (Array.isArray(exec)) lines.push(...exec)
      else lines.push(exec)
    }
  }
  return lines
}