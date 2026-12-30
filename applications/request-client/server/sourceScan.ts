import type { Dirent } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  authorizationIdForSource,
  authorizationSecretPath,
  authorizationSourceSlug,
  authorizationYamlPath,
  isAuthorizationGrant,
  isClientAuthentication,
  normalizedAuthorizationFields,
  type AuthorizationFields,
} from '../src/lib/authorization.ts'
import type {
  PostmanAuth,
  PostmanCollectionFile,
  PostmanEnvironmentFile,
  PostmanEvent,
  PostmanItem,
  PostmanKeyValue,
  PostmanRequest,
} from '../src/lib/types.ts'

export interface SourceTestUser {
  name: string
  username: string
  password: string
  notes: string | null
  sourceFile: string
}

export interface SourceTestUserFolder {
  name: string
  users: SourceTestUser[]
}

export interface SuiteGroupEntry {
  id: string
  name: string
  collections: string[]
  environments: string[]
  testUserFolders: string[]
  authorizations: string[]
  collectionAuthorizations: Record<string, string>
}

export interface SourceAuthorization {
  id: string
  name: string
  grant: AuthorizationFields['grant']
  tokenUrl: string
  clientId: string
  clientSecret: string
  scope: string
  clientAuthentication: AuthorizationFields['clientAuthentication']
  authorizeUrl: string
  redirectUri: string
  tokenEnvKey: string
  sourceFile: string
}

export interface SourceScanResult {
  collections: Array<{
    id: string
    name: string
    raw: PostmanCollectionFile
    sourceFile: string
  }>
  environments: Array<{
    id: string
    name: string
    variables: Record<string, string>
    sourceFile: string
    mtimeMs: number
  }>
  testUsers: SourceTestUserFolder[]
  authorizations: SourceAuthorization[]
  groups: SuiteGroupEntry[]
  warnings: string[]
}

interface YamlCred {
  key: string
  value: string
}

interface YamlAuth {
  type: string
  credentials?: YamlCred[]
}

interface YamlScript {
  type: string
  language?: string
  code?: string
}

function credentialsToPostmanAuth(auth: YamlAuth | undefined): PostmanAuth | undefined {
  if (!auth?.type) return undefined
  const pairs: PostmanKeyValue[] = (auth.credentials ?? []).map((c) => ({
    key: c.key,
    value: c.value,
    type: 'string',
  }))
  const type = auth.type as PostmanAuth['type']
  if (type === 'bearer') return { type: 'bearer', bearer: pairs }
  if (type === 'basic') return { type: 'basic', basic: pairs }
  if (type === 'noauth') return { type: 'noauth' }
  if (type === 'oauth2') return { type: 'oauth2', oauth2: pairs }
  return { type, oauth2: pairs }
}

function scriptsToEvents(scripts: YamlScript[] | undefined): PostmanEvent[] {
  if (!scripts?.length) return []
  const events: PostmanEvent[] = []
  for (const script of scripts) {
    if (script.type === 'afterResponse' || script.type === 'test') {
      const code = script.code ?? ''
      events.push({
        listen: 'test',
        script: {
          type: 'text/javascript',
          exec: code.split('\n'),
        },
      })
    }
    if (script.type === 'beforeRequest' || script.type === 'prerequest') {
      const code = script.code ?? ''
      events.push({
        listen: 'prerequest',
        script: {
          type: 'text/javascript',
          exec: code.split('\n'),
        },
      })
    }
  }
  return events
}

function bodyFromYaml(body: {
  type?: string
  content?: string
} | undefined): PostmanRequest['body'] {
  if (!body?.content) return undefined
  if (body.type === 'json' || body.type === 'application/json') {
    return {
      mode: 'raw',
      raw: body.content.trimEnd(),
      options: { raw: { language: 'json' } },
    }
  }
  return { mode: 'raw', raw: body.content }
}

async function readYamlFile<T>(filePath: string): Promise<T> {
  const text = await fsp.readFile(filePath, 'utf8')
  return parseYaml(text) as T
}

type OrderedItem = PostmanItem & { _order?: number; _sourceFile?: string }

async function loadRequestYaml(filePath: string): Promise<OrderedItem> {
  const doc = await readYamlFile<{
    name: string
    method?: string
    url?: string
    headers?: PostmanKeyValue[]
    body?: { type?: string; content?: string }
    auth?: YamlAuth
    scripts?: YamlScript[]
    description?: string
    order?: number
    mtls?: boolean
  }>(filePath)

  return {
    name: doc.name,
    description: doc.description,
    request: {
      method: doc.method ?? 'GET',
      header: doc.headers,
      url: doc.url,
      auth: credentialsToPostmanAuth(doc.auth),
      body: bodyFromYaml(doc.body),
      ...(doc.mtls === false ? { mtls: false } : {}),
    },
    event: scriptsToEvents(doc.scripts),
    _order: doc.order ?? 0,
  }
}

async function loadFolderItems(dir: string, relativeDir: string): Promise<OrderedItem[]> {
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  const items: OrderedItem[] = []

  for (const entry of entries) {
    if (entry.name === '.resources') continue
    const full = path.join(dir, entry.name)
    if (entry.isFile() && entry.name.endsWith('.request.yaml')) {
      const rel = path.posix.join(relativeDir, entry.name)
      items.push({ ...(await loadRequestYaml(full)), _sourceFile: rel })
      continue
    }
    if (entry.isDirectory()) {
      let folderName = entry.name
      let description: string | undefined
      const defPath = path.join(full, '.resources', 'definition.yaml')
      try {
        const def = await readYamlFile<{
          $kind?: string
          name?: string
          description?: string
          order?: number
        }>(defPath)
        if (def.name) folderName = def.name
        description = def.description
      } catch {
        // folder without definition
      }
      const nested = await loadFolderItems(full, path.posix.join(relativeDir, entry.name))
      items.push({
        name: folderName,
        description,
        item: stripOrder(nested),
        _order: 0,
      })
    }
  }

  items.sort((a, b) => {
    const byOrder = (a._order ?? 0) - (b._order ?? 0)
    if (byOrder !== 0) return byOrder
    return a.name.localeCompare(b.name, undefined, { numeric: true })
  })
  return stripOrder(items)
}

function stripOrder(items: OrderedItem[]): PostmanItem[] {
  return items.map(({ _order: _unused, _sourceFile, item, ...rest }) => ({
    ...rest,
    ...(_sourceFile ? { sourceFile: _sourceFile } : {}),
    ...(item ? { item: item.map(stripOrderLeaf) } : {}),
  }))
}

function stripOrderLeaf(entry: OrderedItem | PostmanItem): PostmanItem {
  if ('_order' in entry && entry._order !== undefined) {
    const { _order: _unused, _sourceFile, item, ...rest } = entry as OrderedItem
    return {
      ...rest,
      ...(_sourceFile ? { sourceFile: _sourceFile } : {}),
      ...(item ? { item: stripOrder(item) } : {}),
    }
  }
  const withItem = entry as PostmanItem
  return {
    ...withItem,
    ...(withItem.item ? { item: withItem.item.map(stripOrderLeaf) } : {}),
  }
}

async function loadCollectionRoot(collectionDir: string, relativeSource: string): Promise<SourceScanResult['collections'][0]> {
  const defPath = path.join(collectionDir, '.resources', 'definition.yaml')
  const def = await readYamlFile<{
    name: string
    description?: string
    auth?: YamlAuth
    variables?: PostmanKeyValue[]
    _postman_id?: string
  }>(defPath)

  const item = stripOrder(await loadFolderItems(collectionDir, relativeSource))
  const raw: PostmanCollectionFile = {
    info: {
      name: def.name,
      description: def.description,
      _postman_id: def._postman_id,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item,
    auth: credentialsToPostmanAuth(def.auth),
    variable: def.variables,
  }

  const id = def._postman_id ?? `collection:${relativeSource}`
  return { id, name: def.name, raw, sourceFile: relativeSource }
}

export function isSourceLayout(root: string): Promise<boolean> {
  return Promise.all([
    fsp.stat(path.join(root, 'environments')).then((s) => s.isDirectory()).catch(() => false),
    fsp.stat(path.join(root, 'collections')).then((s) => s.isDirectory()).catch(() => false),
  ]).then(([a, b]) => a && b)
}

function normalizeGroupEntry(raw: unknown, index: number): SuiteGroupEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const entry = raw as Record<string, unknown>
  const id =
    typeof entry.id === 'string' && entry.id.trim()
      ? entry.id.trim()
      : `group-${index + 1}`
  const name =
    typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : id
  const list = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : []
  const collectionAuthorizations: Record<string, string> = {}
  if (entry.collectionAuthorizations && typeof entry.collectionAuthorizations === 'object') {
    for (const [key, value] of Object.entries(
      entry.collectionAuthorizations as Record<string, unknown>,
    )) {
      if (typeof key === 'string' && key.length > 0 && typeof value === 'string' && value.length > 0) {
        collectionAuthorizations[key] = value
      }
    }
  }
  return {
    id,
    name,
    collections: list(entry.collections),
    environments: list(entry.environments),
    testUserFolders: list(entry.testUserFolders),
    authorizations: list(entry.authorizations),
    collectionAuthorizations,
  }
}

export async function loadSuiteGroups(
  root: string,
): Promise<{ groups: SuiteGroupEntry[]; warnings: string[] }> {
  const file = path.join(root, 'suite.groups.yaml')
  const warnings: string[] = []
  try {
    const doc = await readYamlFile<{ groups?: unknown[] }>(file)
    const groups: SuiteGroupEntry[] = []
    for (const [index, raw] of (doc.groups ?? []).entries()) {
      const entry = normalizeGroupEntry(raw, index)
      if (!entry) {
        warnings.push(`suite.groups.yaml: group ${index + 1} is invalid`)
        continue
      }
      groups.push(entry)
    }
    const ids = new Set<string>()
    for (const group of groups) {
      if (ids.has(group.id)) {
        warnings.push(`suite.groups.yaml: duplicate group id ${group.id}`)
      }
      ids.add(group.id)
    }
    return { groups, warnings }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return { groups: [], warnings }
    warnings.push(
      `suite.groups.yaml: ${e instanceof Error ? e.message : String(e)}`,
    )
    return { groups: [], warnings }
  }
}

export async function scanSourceLayout(root: string): Promise<SourceScanResult> {
  const warnings: string[] = []
  const collections: SourceScanResult['collections'] = []
  const environments: SourceScanResult['environments'] = []
  const testUsers = await scanTestUsers(root, warnings)
  const authorizations = await scanAuthorizations(root, warnings)
  const loadedEnvironments: Array<{
    docId?: string
    name: string
    variables: Record<string, string>
    sourceFile: string
    mtimeMs: number
  }> = []

  const collectionsDir = path.join(root, 'collections')
  const envDir = path.join(root, 'environments')

  try {
    const collectionRoots = await fsp.readdir(collectionsDir, { withFileTypes: true })
    for (const entry of collectionRoots) {
      if (!entry.isDirectory()) continue
      const rel = path.posix.join('collections', entry.name)
      const full = path.join(collectionsDir, entry.name)
      const defPath = path.join(full, '.resources', 'definition.yaml')
      try {
        await fsp.access(defPath)
        collections.push(await loadCollectionRoot(full, rel))
      } catch (e) {
        warnings.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  } catch (e) {
    warnings.push(`collections: ${e instanceof Error ? e.message : String(e)}`)
  }

  try {
    const envFiles = await fsp.readdir(envDir)
    for (const name of envFiles) {
      if (!name.endsWith('.environment.yaml')) continue
      const full = path.join(envDir, name)
      try {
        const stat = await fsp.stat(full)
        const doc = await readYamlFile<{
          name: string
          id?: string
          values: PostmanEnvironmentFile['values']
        }>(full)
        const variables: Record<string, string> = {}
        for (const v of doc.values ?? []) {
          if (v.enabled === false) continue
          variables[v.key] = v.value ?? ''
        }
        const rel = path.posix.join('environments', name)
        loadedEnvironments.push({
          docId: doc.id,
          name: doc.name,
          variables,
          sourceFile: rel,
          mtimeMs: stat.mtimeMs,
        })
      } catch (e) {
        warnings.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  } catch (e) {
    warnings.push(`environments: ${e instanceof Error ? e.message : String(e)}`)
  }

  const idCounts = new Map<string, number>()
  for (const env of loadedEnvironments) {
    if (!env.docId) continue
    idCounts.set(env.docId, (idCounts.get(env.docId) ?? 0) + 1)
  }
  for (const env of loadedEnvironments) {
    const shared = Boolean(env.docId && (idCounts.get(env.docId) ?? 0) > 1)
    environments.push({
      id: env.docId && !shared ? env.docId : `environment:${env.sourceFile}`,
      name: env.name,
      variables: env.variables,
      sourceFile: env.sourceFile,
      mtimeMs: env.mtimeMs,
    })
  }

  collections.sort((a, b) => a.name.localeCompare(b.name))
  environments.sort((a, b) => a.name.localeCompare(b.name))

  const { groups, warnings: groupWarnings } = await loadSuiteGroups(root)
  warnings.push(...groupWarnings)

  return { collections, environments, testUsers, authorizations, groups, warnings }
}

async function readClientSecret(root: string, sourceFile: string): Promise<string> {
  const full = resolveAuthorizationPath(
    root,
    authorizationSecretPath(sourceFile),
    'sensitive/authorizations',
  )
  try {
    const text = await fsp.readFile(full, 'utf8')
    return text.replace(/\r?\n$/, '')
  } catch {
    return ''
  }
}

async function scanAuthorizations(
  root: string,
  warnings: string[],
): Promise<SourceAuthorization[]> {
  const dir = path.join(root, 'authorizations')
  let files: string[]
  try {
    files = await fsp.readdir(dir)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return []
    warnings.push(`authorizations: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }

  const authorizations: SourceAuthorization[] = []
  for (const file of files) {
    if (!file.endsWith('.authorization.yaml')) continue
    const rel = path.posix.join('authorizations', file)
    try {
      authorizationSourceSlug(rel)
      const doc = await readYamlFile<Record<string, unknown>>(path.join(dir, file))
      const name = typeof doc.name === 'string' ? doc.name.trim() : ''
      const grant = typeof doc.grant === 'string' ? doc.grant : ''
      if (!name || !isAuthorizationGrant(grant)) {
        warnings.push(`${rel}: name and grant are required`)
        continue
      }
      const clientAuthentication =
        typeof doc.clientAuthentication === 'string' &&
        isClientAuthentication(doc.clientAuthentication)
          ? doc.clientAuthentication
          : 'header'
      if (
        typeof doc.clientAuthentication === 'string' &&
        doc.clientAuthentication !== '' &&
        !isClientAuthentication(doc.clientAuthentication)
      ) {
        warnings.push(`${rel}: clientAuthentication must be header or body`)
      }
      const text = (key: string): string => {
        const value = doc[key]
        return typeof value === 'string' ? value : ''
      }
      authorizations.push({
        id: authorizationIdForSource(rel),
        name,
        grant,
        tokenUrl: text('tokenUrl'),
        clientId: text('clientId'),
        clientSecret: await readClientSecret(root, rel),
        scope: text('scope'),
        clientAuthentication,
        authorizeUrl: text('authorizeUrl'),
        redirectUri: text('redirectUri'),
        tokenEnvKey: text('tokenEnvKey'),
        sourceFile: rel,
      })
    } catch (error) {
      warnings.push(`${rel}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  authorizations.sort((a, b) => a.name.localeCompare(b.name) || a.sourceFile.localeCompare(b.sourceFile))
  return authorizations
}

function resolveAuthorizationPath(root: string, relative: string, folder: string): string {
  const normalized = relative.replaceAll('\\', '/')
  if (!normalized.startsWith(`${folder}/`) || normalized.includes('..')) {
    throw new Error(`Authorization file is not in ${folder}.`)
  }
  const base = path.resolve(root, folder)
  const full = path.resolve(root, normalized)
  if (full !== base && !full.startsWith(`${base}${path.sep}`)) {
    throw new Error(`Authorization file is not in ${folder}.`)
  }
  return full
}

function authorizationDocument(fields: AuthorizationFields): Record<string, string> {
  const normalized = normalizedAuthorizationFields(fields)
  return {
    $kind: 'authorization',
    name: normalized.name,
    grant: normalized.grant,
    tokenUrl: normalized.tokenUrl,
    clientId: normalized.clientId,
    scope: normalized.scope,
    clientAuthentication: normalized.clientAuthentication,
    authorizeUrl: normalized.authorizeUrl,
    redirectUri: normalized.redirectUri,
    ...(normalized.tokenEnvKey ? { tokenEnvKey: normalized.tokenEnvKey } : {}),
  }
}

async function writeClientSecret(
  root: string,
  sourceFile: string,
  clientSecret: string,
): Promise<void> {
  const relative = authorizationSecretPath(sourceFile)
  const full = resolveAuthorizationPath(root, relative, 'sensitive/authorizations')
  if (!clientSecret) {
    await fsp.rm(full, { force: true })
    return
  }
  await fsp.mkdir(path.dirname(full), { recursive: true })
  await fsp.writeFile(full, `${clientSecret}\n`, 'utf8')
}

export async function createAuthorizationFile(
  root: string,
  fields: AuthorizationFields,
): Promise<string> {
  const normalized = normalizedAuthorizationFields(fields)
  if (!normalized.name) throw new Error('Name is required.')
  if (!isAuthorizationGrant(normalized.grant)) throw new Error('Grant is required.')
  const sourceFile = authorizationYamlPath(normalized.name)
  const full = resolveAuthorizationPath(root, sourceFile, 'authorizations')
  try {
    await fsp.stat(full)
    let existingName = normalized.name
    try {
      const doc = await readYamlFile<Record<string, unknown>>(full)
      if (typeof doc.name === 'string' && doc.name.trim()) {
        existingName = doc.name.trim()
      }
    } catch {
      // use the requested name in the error
    }
    throw new Error(
      `An authorization named ${existingName} already exists. Select it on the Authorize tab instead of creating another.`,
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await fsp.mkdir(path.dirname(full), { recursive: true })
  const out = stringifyYaml(authorizationDocument(normalized), { lineWidth: 0 })
  await fsp.writeFile(full, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
  await writeClientSecret(root, sourceFile, normalized.clientSecret)
  return sourceFile
}

export async function updateAuthorizationFile(
  root: string,
  sourceFile: string,
  fields: AuthorizationFields,
): Promise<void> {
  authorizationSourceSlug(sourceFile)
  const normalized = normalizedAuthorizationFields(fields)
  if (!normalized.name) throw new Error('Name is required.')
  if (!isAuthorizationGrant(normalized.grant)) throw new Error('Grant is required.')
  const full = resolveAuthorizationPath(root, sourceFile, 'authorizations')
  await fsp.access(full)
  const out = stringifyYaml(authorizationDocument(normalized), { lineWidth: 0 })
  await fsp.writeFile(full, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
  await writeClientSecret(root, sourceFile, normalized.clientSecret)
}

async function scanTestUsers(
  root: string,
  warnings: string[],
): Promise<SourceTestUserFolder[]> {
  const dir = path.join(root, 'test-users')
  let entries: Dirent[]
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return []
    warnings.push(`test-users: ${e instanceof Error ? e.message : String(e)}`)
    return []
  }

  const folders: SourceTestUserFolder[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const folderPath = path.join(dir, entry.name)
    let files: string[]
    try {
      files = await fsp.readdir(folderPath)
    } catch (e) {
      warnings.push(
        `test-users/${entry.name}: ${e instanceof Error ? e.message : String(e)}`,
      )
      continue
    }

    const users: SourceTestUser[] = []
    for (const file of files) {
      if (!file.endsWith('.user.yaml')) continue
      const rel = path.posix.join('test-users', entry.name, file)
      try {
        const doc = await readYamlFile<{
          name?: unknown
          username?: unknown
          password?: unknown
          notes?: unknown
        }>(path.join(folderPath, file))
        if (typeof doc.username !== 'string' || doc.username.trim() === '') {
          warnings.push(`${rel}: username is required`)
          continue
        }
        if (typeof doc.password !== 'string' || doc.password === '') {
          warnings.push(`${rel}: password is required`)
          continue
        }
        const notes =
          typeof doc.notes === 'string' && doc.notes.trim() ? doc.notes.trim() : null
        users.push({
          name:
            typeof doc.name === 'string' && doc.name.trim()
              ? doc.name.trim()
              : doc.username.trim(),
          username: doc.username,
          password: doc.password,
          notes,
          sourceFile: rel,
        })
      } catch (e) {
        warnings.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    users.sort(
      (a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username),
    )
    if (users.length > 0) folders.push({ name: entry.name, users })
  }

  folders.sort((a, b) => a.name.localeCompare(b.name))
  return folders
}

export interface NewTestUser {
  folder: string
  name?: string
  username: string
  password: string
  notes?: string
}

function plainPathSegment(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[\\/\0]/.test(trimmed)) {
    throw new Error(`${label} cannot include path separators.`)
  }
  return trimmed
}

export async function writeTestUser(root: string, input: NewTestUser): Promise<void> {
  const folder = plainPathSegment(input.folder ?? '', 'Folder')
  const username = plainPathSegment(input.username ?? '', 'Username')
  if (typeof input.password !== 'string' || input.password === '') {
    throw new Error('Password is required.')
  }
  const name = input.name?.trim() ?? ''
  const notes = input.notes?.trim() ?? ''
  const usersRoot = path.resolve(root, 'test-users')
  const full = path.resolve(usersRoot, folder, `${username}.user.yaml`)
  if (full !== path.join(usersRoot, folder, `${username}.user.yaml`)) {
    throw new Error('Folder name cannot include path separators.')
  }
  try {
    await fsp.stat(full)
    throw new Error(`A test user named ${username} already exists in ${folder}.`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await fsp.mkdir(path.dirname(full), { recursive: true })
  const doc: Record<string, string> = { $kind: 'test-user' }
  if (name) doc.name = name
  doc.username = username
  doc.password = input.password
  if (notes) doc.notes = notes
  const out = stringifyYaml(doc, { lineWidth: 0 })
  await fsp.writeFile(full, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
}

export async function updateTestUserNotes(
  root: string,
  sourceFile: string,
  notes: string,
): Promise<void> {
  const normalized = sourceFile.replaceAll('\\', '/')
  if (
    !normalized.startsWith('test-users/') ||
    normalized.includes('..') ||
    !normalized.endsWith('.user.yaml')
  ) {
    throw new Error('Test user file is not in test-users.')
  }
  const usersRoot = path.resolve(root, 'test-users')
  const full = path.resolve(root, normalized)
  if (!full.startsWith(`${usersRoot}${path.sep}`)) {
    throw new Error('Test user file is not in test-users.')
  }
  const doc = await readYamlFile<Record<string, unknown>>(full)
  const trimmed = notes.trim()
  if (trimmed) doc.notes = trimmed
  else delete doc.notes
  const out = stringifyYaml(doc, { lineWidth: 0 })
  await fsp.writeFile(full, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
}

export interface RequestWritePayload {
  method: string
  url: string
  headers: Record<string, string>
  body: string
}

export async function writeRequest(
  root: string,
  sourceFile: string,
  payload: RequestWritePayload,
): Promise<void> {
  const normalized = sourceFile.replaceAll('\\', '/')
  if (
    !normalized.startsWith('collections/') ||
    normalized.includes('..') ||
    !normalized.endsWith('.request.yaml')
  ) {
    throw new Error('Request file is not in collections.')
  }
  const collectionsRoot = path.resolve(root, 'collections')
  const full = path.resolve(root, normalized)
  if (!full.startsWith(`${collectionsRoot}${path.sep}`)) {
    throw new Error('Request file is not in collections.')
  }

  const doc = await readYamlFile<{
    headers?: Array<{
      key: string
      value: string
      type?: string
      disabled?: boolean
      description?: string
    }>
    body?: { type?: string; content?: string }
    [key: string]: unknown
  }>(full)

  const byKey = new Map((doc.headers ?? []).map((header) => [header.key, header]))
  doc.method = payload.method.toUpperCase()
  doc.url = payload.url
  doc.headers = Object.entries(payload.headers).map(([key, value]) => {
    const prev = byKey.get(key)
    return {
      key,
      value,
      type: prev?.type ?? 'text',
      ...(prev?.disabled ? { disabled: prev.disabled } : {}),
      ...(prev?.description ? { description: prev.description } : {}),
    }
  })

  if (payload.body) {
    const bodyType = doc.body?.type ?? 'json'
    doc.body = { type: bodyType, content: payload.body }
  } else {
    delete doc.body
  }

  const out = stringifyYaml(doc, { lineWidth: 0 })
  await fsp.writeFile(full, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
}

export async function writeEnvironmentVariables(
  root: string,
  sourceFile: string,
  variables: Record<string, string>,
): Promise<void> {
  const normalized = sourceFile.replaceAll('\\', '/')
  if (
    !normalized.startsWith('environments/') ||
    normalized.includes('..') ||
    !normalized.endsWith('.environment.yaml')
  ) {
    throw new Error('Environment file is not in environments.')
  }
  const environmentsRoot = path.resolve(root, 'environments')
  const full = path.resolve(root, normalized)
  if (!full.startsWith(`${environmentsRoot}${path.sep}`)) {
    throw new Error('Environment file is not in environments.')
  }
  const doc = await readYamlFile<{
    $kind?: string
    name: string
    id?: string
    values?: Array<{
      key: string
      value: string
      enabled?: boolean
      secret?: boolean
      type?: string
    }>
  }>(full)

  const values = doc.values ?? []
  const byKey = new Map<string, (typeof values)[number]>()
  const deduped: typeof values = []
  for (const entry of values) {
    const prior = byKey.get(entry.key)
    if (prior) {
      const index = deduped.indexOf(prior)
      if (index >= 0) deduped.splice(index, 1)
    }
    byKey.set(entry.key, entry)
    deduped.push(entry)
  }
  doc.values = deduped

  for (const [key, rawValue] of Object.entries(variables)) {
    const value = rawValue ?? ''
    const existing = byKey.get(key)
    if (existing) {
      existing.value = value
      if (existing.enabled === undefined) existing.enabled = true
    } else {
      const secret = /(secret|token|password)/i.test(key)
      const created = {
        key,
        value,
        enabled: true,
        ...(secret ? { secret: true } : {}),
      }
      doc.values.push(created)
      byKey.set(key, created)
    }
  }

  const out = stringifyYaml(doc, { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE' })
  await fsp.writeFile(full, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
}