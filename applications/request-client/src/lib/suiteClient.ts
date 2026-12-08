import type { PostmanCollectionFile } from './types'

export interface SuiteCollectionPayload {
  id: string
  name: string
  raw: PostmanCollectionFile
  sourceFile: string
}

export interface SuiteEnvironmentPayload {
  id: string
  name: string
  variables: Record<string, string>
  sourceFile: string
  mtimeMs: number
}

export interface SuiteTestUser {
  name: string
  username: string
  password: string
  notes: string | null
  sourceFile: string
}

export interface SuiteTestUserFolder {
  name: string
  users: SuiteTestUser[]
}

export interface SuiteStatePayload {
  suitePath: string | null
  layout: 'source' | 'legacy' | null
  revision: number
  error: string | null
  collections: SuiteCollectionPayload[]
  environments: SuiteEnvironmentPayload[]
  testUsers: SuiteTestUserFolder[]
}

export async function fetchSuiteState(): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite')
  if (!res.ok) {
    throw new Error(await res.text())
  }
  return (await res.json()) as SuiteStatePayload
}

export async function setSuitePath(suitePath: string | null): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ suitePath }),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `Failed to set suite path (${res.status})`)
  }
  return (await res.json()) as SuiteStatePayload
}

export interface PersistRequestInput {
  sourceFile: string
  method: string
  url: string
  headers: Record<string, string>
  body: string
}

export async function persistRequestToDisk(
  input: PersistRequestInput,
): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite/request', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const text = await res.text()
    try {
      const payload = JSON.parse(text) as { error?: string }
      throw new Error(payload.error || text)
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(text || 'Could not save request.')
      throw error
    }
  }
  return (await res.json()) as SuiteStatePayload
}

export async function persistEnvironmentToDisk(
  sourceFile: string,
  variables: Record<string, string>,
): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite/environment', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceFile, variables }),
  })
  if (!res.ok) {
    throw new Error(await res.text())
  }
  return (await res.json()) as SuiteStatePayload
}

export interface NewTestUserInput {
  folder: string
  name?: string
  username: string
  password: string
  notes?: string
}

export async function createTestUser(input: NewTestUserInput): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite/test-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const text = await res.text()
    try {
      const payload = JSON.parse(text) as { error?: string }
      throw new Error(payload.error || text)
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(text || 'Could not add test user.')
      throw error
    }
  }
  return (await res.json()) as SuiteStatePayload
}

export async function updateTestUserNotes(
  sourceFile: string,
  notes: string,
): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite/test-user', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceFile, notes }),
  })
  if (!res.ok) {
    const text = await res.text()
    try {
      const payload = JSON.parse(text) as { error?: string }
      throw new Error(payload.error || text)
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(text || 'Could not save notes.')
      throw error
    }
  }
  return (await res.json()) as SuiteStatePayload
}

export async function refreshSuite(): Promise<SuiteStatePayload> {
  const res = await fetch('/api/suite/refresh', { method: 'POST' })
  if (!res.ok) {
    throw new Error(await res.text())
  }
  return (await res.json()) as SuiteStatePayload
}