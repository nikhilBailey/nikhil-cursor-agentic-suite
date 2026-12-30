import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect } from 'vite'
import type { AuthorizationFields } from '../src/lib/authorization.ts'
import type {
  PostmanCollectionFile,
  PostmanEnvironmentFile,
} from '../src/lib/types.ts'
import {
  isSourceLayout,
  scanSourceLayout,
  createAuthorizationFile,
  writeEnvironmentVariables,
  writeRequest,
  updateAuthorizationFile,
  updateTestUserNotes,
  writeTestUser,
  type RequestWritePayload,
  type NewTestUser,
  type SourceAuthorization,
  type SourceScanResult,
  type SourceTestUserFolder,
  type SuiteGroupEntry,
} from './sourceScan.ts'

function collectionIdFromFile(
  file: PostmanCollectionFile,
  sourceFile: string,
): string {
  return file.info._postman_id ?? `collection:${sourceFile}`
}

function parseEnvironmentFile(file: PostmanEnvironmentFile): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const v of file.values) {
    if (v.enabled === false) continue
    vars[v.key] = v.value ?? ''
  }
  return vars
}

export interface SuiteConfig {
  suitePath: string | null
}

export interface SuiteCollectionEntry {
  id: string
  name: string
  raw: PostmanCollectionFile
  sourceFile: string
}

export interface SuiteEnvironmentEntry {
  id: string
  name: string
  variables: Record<string, string>
  sourceFile: string
  mtimeMs: number
}

export interface SuiteState {
  suitePath: string | null
  layout: 'source' | 'legacy' | null
  revision: number
  error: string | null
  collections: SuiteCollectionEntry[]
  environments: SuiteEnvironmentEntry[]
  testUsers: SourceTestUserFolder[]
  authorizations: SourceAuthorization[]
  groups: SuiteGroupEntry[]
}

const CONFIG_DIR = path.join(process.cwd(), '.request-client')
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json')

let revision = 0
let state: SuiteState = {
  suitePath: null,
  layout: null,
  revision: 0,
  error: null,
  collections: [],
  environments: [],
  testUsers: [],
  authorizations: [],
  groups: [],
}

let writeInProgress = false

let watcher: fs.FSWatcher | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null

async function loadConfig(): Promise<SuiteConfig> {
  try {
    const raw = await fsp.readFile(CONFIG_FILE, 'utf8')
    const parsed = JSON.parse(raw) as SuiteConfig
    return {
      suitePath:
        typeof parsed.suitePath === 'string' && parsed.suitePath.length > 0
          ? parsed.suitePath
          : null,
    }
  } catch {
    return { suitePath: null }
  }
}

async function saveConfig(config: SuiteConfig): Promise<void> {
  await fsp.mkdir(CONFIG_DIR, { recursive: true })
  await fsp.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8')
}

function expandHome(suitePath: string): string {
  const trimmed = suitePath.trim()
  if (trimmed.startsWith('~/')) {
    return path.join(os.homedir(), trimmed.slice(2))
  }
  return trimmed
}

async function validateSuitePath(suitePath: string): Promise<string> {
  const resolved = path.resolve(expandHome(suitePath))
  const stat = await fsp.stat(resolved)
  if (!stat.isDirectory()) {
    throw new Error('Path is not a directory')
  }
  return resolved
}

function mergeScan(
  scanned: SourceScanResult,
): {
  collections: SuiteCollectionEntry[]
  environments: SuiteEnvironmentEntry[]
  testUsers: SourceTestUserFolder[]
  authorizations: SourceAuthorization[]
  groups: SuiteGroupEntry[]
  warnings: string[]
} {
  return {
    collections: scanned.collections,
    environments: scanned.environments,
    testUsers: scanned.testUsers,
    authorizations: scanned.authorizations,
    groups: scanned.groups,
    warnings: scanned.warnings,
  }
}

export async function scanSuiteDirectory(
  suitePath: string,
): Promise<{
  collections: SuiteCollectionEntry[]
  environments: SuiteEnvironmentEntry[]
  testUsers: SourceTestUserFolder[]
  authorizations: SourceAuthorization[]
  groups: SuiteGroupEntry[]
  warnings: string[]
  layout: 'source' | 'legacy'
}> {
  if (await isSourceLayout(suitePath)) {
    const scanned = await scanSourceLayout(suitePath)
    return { ...mergeScan(scanned), layout: 'source' }
  }
  const collections: SuiteCollectionEntry[] = []
  const environments: SuiteEnvironmentEntry[] = []
  const warnings: string[] = []
  const loadedEnvironments: Array<{
    raw: PostmanEnvironmentFile
    name: string
    sourceFile: string
    mtimeMs: number
  }> = []
  const entries = await fsp.readdir(suitePath)

  for (const name of entries) {
    const fullPath = path.join(suitePath, name)
    let stat: Awaited<ReturnType<typeof fsp.stat>>
    try {
      stat = await fsp.stat(fullPath)
    } catch (e) {
      warnings.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
      continue
    }
    if (!stat.isFile()) continue

    if (name.endsWith('.postman_collection.json')) {
      try {
        const text = await fsp.readFile(fullPath, 'utf8')
        const raw = JSON.parse(text) as PostmanCollectionFile
        collections.push({
          id: collectionIdFromFile(raw, name),
          name: raw.info?.name ?? name,
          raw,
          sourceFile: name,
        })
      } catch (e) {
        warnings.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
      }
      continue
    }

    if (name.endsWith('.postman_environment.json')) {
      try {
        const text = await fsp.readFile(fullPath, 'utf8')
        const raw = JSON.parse(text) as PostmanEnvironmentFile
        loadedEnvironments.push({
          raw,
          name: raw.name,
          sourceFile: name,
          mtimeMs: stat.mtimeMs,
        })
      } catch (e) {
        warnings.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }

  const legacyIdCounts = new Map<string, number>()
  for (const env of loadedEnvironments) {
    if (!env.raw.id) continue
    legacyIdCounts.set(env.raw.id, (legacyIdCounts.get(env.raw.id) ?? 0) + 1)
  }
  for (const env of loadedEnvironments) {
    const shared = Boolean(env.raw.id && (legacyIdCounts.get(env.raw.id) ?? 0) > 1)
    environments.push({
      id: env.raw.id && !shared ? env.raw.id : `environment:${env.sourceFile}`,
      name: env.name,
      variables: parseEnvironmentFile(env.raw),
      sourceFile: env.sourceFile,
      mtimeMs: env.mtimeMs,
    })
  }

  collections.sort((a, b) => a.name.localeCompare(b.name))
  environments.sort((a, b) => a.name.localeCompare(b.name))
  return {
    collections,
    environments,
    testUsers: [],
    authorizations: [],
    groups: [],
    warnings,
    layout: 'legacy',
  }
}

async function refreshFromDisk(): Promise<void> {
  if (!state.suitePath) {
    state = {
      suitePath: null,
      layout: null,
      revision: ++revision,
      error: null,
      collections: [],
      environments: [],
      testUsers: [],
      authorizations: [],
      groups: [],
    }
    return
  }

  try {
    const resolved = await validateSuitePath(state.suitePath)
    state.suitePath = resolved
    const scanned = await scanSuiteDirectory(resolved)
    state = {
      suitePath: resolved,
      layout: scanned.layout,
      revision: ++revision,
      error:
        scanned.warnings.length > 0 ? scanned.warnings.join('; ') : null,
      collections: scanned.collections,
      environments: scanned.environments,
      testUsers: scanned.testUsers,
      authorizations: scanned.authorizations,
      groups: scanned.groups,
    }
  } catch (e) {
    state = {
      ...state,
      revision: ++revision,
      error: e instanceof Error ? e.message : String(e),
      collections: [],
      environments: [],
      testUsers: [],
      authorizations: [],
      groups: [],
    }
  }
}

function stopWatcher(): void {
  if (watcher) {
    watcher.close()
    watcher = null
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function scheduleRefresh(): void {
  if (writeInProgress) return
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    void refreshFromDisk()
  }, 300)
}

function startWatcher(suitePath: string): void {
  stopWatcher()
  watcher = fs.watch(suitePath, { persistent: true, recursive: true }, () => {
    scheduleRefresh()
  })
  watcher.on('error', () => {
    scheduleRefresh()
  })
}

export async function setSuitePath(suitePath: string | null): Promise<SuiteState> {
  stopWatcher()
  if (suitePath === null || suitePath.trim() === '') {
    await saveConfig({ suitePath: null })
    state.suitePath = null
    await refreshFromDisk()
    return getSuiteState()
  }

  const resolved = await validateSuitePath(suitePath)
  await saveConfig({ suitePath: resolved })
  state.suitePath = resolved
  await refreshFromDisk()
  startWatcher(resolved)
  return getSuiteState()
}

export function getSuiteState(): SuiteState {
  return state
}

export async function initSuiteFromConfig(): Promise<void> {
  const envPath = process.env.REQUEST_CLIENT_SOURCE_DIR?.trim()
  const config = await loadConfig()
  const suitePath = envPath || config.suitePath || null
  if (!suitePath) return
  try {
    await setSuitePath(suitePath)
  } catch (e) {
    state = {
      ...state,
      suitePath: null,
      layout: null,
      error: e instanceof Error ? e.message : String(e),
      collections: [],
      environments: [],
      testUsers: [],
      authorizations: [],
      groups: [],
    }
  }
}

export async function createAuthorization(fields: AuthorizationFields): Promise<SuiteState> {
  if (!state.suitePath || state.layout !== 'source') {
    throw new Error('Saving an authorization requires a source layout suite path')
  }
  writeInProgress = true
  try {
    await createAuthorizationFile(state.suitePath, fields)
    await refreshFromDisk()
  } finally {
    writeInProgress = false
  }
  return getSuiteState()
}

export async function saveAuthorization(
  sourceFile: string,
  fields: AuthorizationFields,
): Promise<SuiteState> {
  if (!state.suitePath || state.layout !== 'source') {
    throw new Error('Saving an authorization requires a source layout suite path')
  }
  writeInProgress = true
  try {
    await updateAuthorizationFile(state.suitePath, sourceFile, fields)
    await refreshFromDisk()
  } finally {
    writeInProgress = false
  }
  return getSuiteState()
}

export async function createTestUser(input: NewTestUser): Promise<SuiteState> {
  if (!state.suitePath || state.layout !== 'source') {
    throw new Error('Adding a test user requires a source layout suite path')
  }
  writeInProgress = true
  try {
    await writeTestUser(state.suitePath, input)
    await refreshFromDisk()
  } finally {
    writeInProgress = false
  }
  return getSuiteState()
}

export async function saveTestUserNotes(sourceFile: string, notes: string): Promise<SuiteState> {
  if (!state.suitePath || state.layout !== 'source') {
    throw new Error('Editing test user notes requires a source layout suite path')
  }
  writeInProgress = true
  try {
    await updateTestUserNotes(state.suitePath, sourceFile, notes)
    await refreshFromDisk()
  } finally {
    writeInProgress = false
  }
  return getSuiteState()
}

export async function persistRequest(
  sourceFile: string,
  payload: RequestWritePayload,
): Promise<SuiteState> {
  if (!state.suitePath || state.layout !== 'source') {
    throw new Error('Request persistence requires a source layout suite path')
  }
  writeInProgress = true
  try {
    await writeRequest(state.suitePath, sourceFile, payload)
    await refreshFromDisk()
  } finally {
    writeInProgress = false
  }
  return getSuiteState()
}

export async function persistEnvironmentVariables(
  sourceFile: string,
  variables: Record<string, string>,
): Promise<SuiteState> {
  if (!state.suitePath || state.layout !== 'source') {
    throw new Error('Environment persistence requires a source layout suite path')
  }
  writeInProgress = true
  try {
    await writeEnvironmentVariables(state.suitePath, sourceFile, variables)
    await refreshFromDisk()
  } finally {
    writeInProgress = false
  }
  return getSuiteState()
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

export function createSuiteMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (!req.url?.startsWith('/api/suite')) {
      next()
      return
    }

    void (async () => {
      try {
        if (req.method === 'GET' && req.url === '/api/suite') {
          sendJson(res, 200, getSuiteState())
          return
        }

        if (req.method === 'PUT' && req.url === '/api/suite') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as { suitePath?: string | null }
          const nextState = await setSuitePath(
            body.suitePath === undefined ? null : body.suitePath,
          )
          sendJson(res, 200, nextState)
          return
        }

        if (req.method === 'POST' && req.url === '/api/suite/refresh') {
          await refreshFromDisk()
          sendJson(res, 200, getSuiteState())
          return
        }

        if (req.method === 'POST' && req.url === '/api/suite/test-user') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as NewTestUser
          if (!body.folder || !body.username || !body.password) {
            sendJson(res, 400, { error: 'folder, username, and password are required' })
            return
          }
          const next = await createTestUser(body)
          sendJson(res, 200, next)
          return
        }

        if (req.method === 'PUT' && req.url === '/api/suite/test-user') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as { sourceFile?: string; notes?: string }
          if (!body.sourceFile || body.notes === undefined) {
            sendJson(res, 400, { error: 'sourceFile and notes are required' })
            return
          }
          const next = await saveTestUserNotes(body.sourceFile, body.notes)
          sendJson(res, 200, next)
          return
        }

        if (req.method === 'POST' && req.url === '/api/suite/authorization') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as AuthorizationFields
          if (!body.name || !body.grant) {
            sendJson(res, 400, { error: 'name and grant are required' })
            return
          }
          const next = await createAuthorization(body)
          sendJson(res, 200, next)
          return
        }

        if (req.method === 'PUT' && req.url === '/api/suite/authorization') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as AuthorizationFields & { sourceFile?: string }
          if (!body.sourceFile || !body.name || !body.grant) {
            sendJson(res, 400, { error: 'sourceFile, name, and grant are required' })
            return
          }
          const next = await saveAuthorization(body.sourceFile, body)
          sendJson(res, 200, next)
          return
        }

        if (req.method === 'PUT' && req.url === '/api/suite/environment') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as {
            sourceFile?: string
            variables?: Record<string, string>
          }
          if (!body.sourceFile || !body.variables) {
            sendJson(res, 400, { error: 'sourceFile and variables are required' })
            return
          }
          const next = await persistEnvironmentVariables(
            body.sourceFile,
            body.variables,
          )
          sendJson(res, 200, next)
          return
        }

        if (req.method === 'PUT' && req.url === '/api/suite/request') {
          const raw = await readBody(req)
          const body = JSON.parse(raw) as {
            sourceFile?: string
            method?: string
            url?: string
            headers?: Record<string, string>
            body?: string
          }
          if (
            !body.sourceFile ||
            !body.method ||
            body.url === undefined ||
            !body.headers ||
            body.body === undefined
          ) {
            sendJson(res, 400, {
              error: 'sourceFile, method, url, headers, and body are required',
            })
            return
          }
          const next = await persistRequest(body.sourceFile, {
            method: body.method,
            url: body.url,
            headers: body.headers,
            body: body.body,
          })
          sendJson(res, 200, next)
          return
        }

        sendJson(res, 404, { error: 'Not found' })
      } catch (e) {
        sendJson(res, 500, {
          error: e instanceof Error ? e.message : 'Suite API failed',
        })
      }
    })()
  }
}