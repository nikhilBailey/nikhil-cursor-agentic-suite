import type { ProxyResponse, ScriptRunResult } from './types'

function runExecLines(
  exec: string[],
  pm: unknown,
): void {
  const script = exec.join('\n')
  const fn = new Function('pm', script)
  fn(pm)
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
    expect: (actual: unknown) => ({
      to: {
        eql: (expected: unknown) => {
          if (actual !== expected) {
            throw new Error(`expected ${String(expected)} but got ${String(actual)}`)
          }
        },
        be: {
          a: (typeName: string) => {
            const t = typeof actual
            if (typeName === 'string' && t !== 'string') {
              throw new Error(`expected string but got ${t}`)
            }
            if (typeName === 'number' && t !== 'number') {
              throw new Error(`expected number but got ${t}`)
            }
          },
          ok: () => {
            if (!actual) throw new Error('expected value to be truthy')
          },
        },
      },
    }),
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