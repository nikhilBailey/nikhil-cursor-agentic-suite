import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { AuthorizeConfigForm } from './components/AuthorizeConfigForm'
import { AuthorizePanel } from './components/AuthorizePanel'
import { CollectionTree } from './components/CollectionTree'
import { DevTools } from './components/DevTools'
import { LastSentPanel } from './components/LastSentPanel'
import { DraftActions } from './components/DraftActions'
import { EnvironmentEditor } from './components/EnvironmentEditor'
import { RequestPanel } from './components/RequestPanel'
import { UnsavedChangesModal } from './components/UnsavedChangesModal'
import { ResponsePanel } from './components/ResponsePanel'
import { SuiteSettings } from './components/SuiteSettings'
import { TestUsers } from './components/TestUsers'
import {
  authorizationHeaderValue,
  buildOutgoingRequest,
  canonicalizeAuthorizationHeader,
  collectionIdFromFile,
  environmentIdFromFile,
  flattenRequests,
  parseEnvironmentFile,
  replaceItemAtPath,
  stripBearerPrefix,
} from './lib/collection'
import { outgoingFromEditor, parseHeaderText } from './lib/requestEdit'
import {
  applyRequestFieldsToItem,
  isRequestDraftDirty,
  requestFieldsEqual,
  savedRequestFields,
  type RequestDraftFields,
} from './lib/requestDraft'
import {
  authorizationFieldsEqual,
  authorizationIdForSource,
  authorizationSaveConflict,
  authorizationYamlPath,
  findAuthorizationByYamlPath,
  blankAuthorizationFields,
  normalizedAuthorizationFields,
  type AuthorizationFields,
} from './lib/authorization'
import {
  authorizationTokenClearPatches,
  authorizationTokenTargets,
  readAuthorizationTokenPreview,
} from './lib/authorizationTokenStorage'
import { collectionVariablesToMap, substitute } from './lib/variables'
import {
  buildClientCredentialsFromFieldsOrThrow,
  clientCredentialsTokenError,
  extractAccessToken,
  authorizationFieldsFromCollection,
  jwtPayloadSummary,
  readAuthorizationCodeFromFields,
} from './lib/oauth'
import { sendThroughProxy } from './lib/proxyClient'
import {
  assertNoEmptyUrlPathSegments,
  collectPrerequestScripts,
  collectTestScripts,
  runPrerequestScripts,
  runTestScripts,
} from './lib/scripts'
import {
  loadCollectionTreeFolderState,
  saveCollectionTreeFolderState,
} from './lib/collectionTreeState'
import {
  authorizationsForApplicationGroup,
  filterByGroup,
  filterTestUserFolders,
  pickAuthorizationId,
  pickDefaultId,
} from './lib/groups'
import {
  loadActiveAuthorizationIdForScope,
  loadActiveAuthorizationIdForSuite,
  loadActiveCollectionId,
  loadActiveEnvironmentId,
  loadActiveEnvironmentIdForScope,
  loadActiveGroupIdForSuite,
  loadCollectionTokens,
  loadCollections,
  loadEnvMtimes,
  loadEnvOverrides,
  loadEnvironments,
  saveActiveAuthorizationIdForScope,
  saveActiveAuthorizationIdForSuite,
  saveActiveCollectionId,
  saveActiveEnvironmentId,
  saveActiveEnvironmentIdForScope,
  saveActiveGroupIdForSuite,
  saveCollectionTokens,
  saveCollections,
  saveEnvMtimes,
  saveEnvOverrides,
  saveEnvironments,
} from './lib/storage'
import { isEnvironmentDraftDirty, isSecretEnvironmentKey } from './lib/environmentDraft'
import {
  createAuthorization,
  createTestUser,
  persistEnvironmentToDisk,
  persistRequestToDisk,
  updateAuthorization,
  updateTestUserNotes,
} from './lib/suiteClient'
import type { SuiteAuthorizationPayload } from './lib/suiteClient'
import { useSuiteSync } from './lib/useSuiteSync'
import type {
  OutgoingRequest,
  PostmanCollectionFile,
  PostmanEnvironmentFile,
  ProxyResponse,
  ScriptRunResult,
  SentRequestRecord,
  StoredCollection,
  StoredEnvironment,
} from './lib/types'


type WorkspaceTab = 'requests' | 'environment' | 'authorize' | 'last-sent' | 'devtools' | 'test-users'

type PendingEnvironmentLeave =
  | { kind: 'tab'; tab: WorkspaceTab }
  | { kind: 'environment'; id: string }

type PendingRequestLeave =
  | { kind: 'tab'; tab: WorkspaceTab }
  | { kind: 'request'; id: string }
  | { kind: 'collection'; id: string }

type PendingAuthorizationLeave =
  | { kind: 'tab'; tab: WorkspaceTab }
  | { kind: 'authorization'; id: string }
  | { kind: 'new' }

type PendingLeave =
  | { type: 'environment'; action: PendingEnvironmentLeave }
  | { type: 'request'; action: PendingRequestLeave }
  | { type: 'authorization'; action: PendingAuthorizationLeave }

function authorizationFieldsOf(entry: SuiteAuthorizationPayload): AuthorizationFields {
  return {
    name: entry.name,
    grant: entry.grant,
    tokenUrl: entry.tokenUrl,
    clientId: entry.clientId,
    clientSecret: entry.clientSecret,
    scope: entry.scope,
    clientAuthentication: entry.clientAuthentication,
    authorizeUrl: entry.authorizeUrl,
    redirectUri: entry.redirectUri,
    tokenEnvKey: entry.tokenEnvKey,
  }
}

function requestIdFromPath(path: string[]): string {
  return path.join(' / ')
}

export default function App() {
  const { suiteState, suiteError, savingPath, saveSuitePath, applySuiteState } = useSuiteSync()

  const [collectionTokens, setCollectionTokens] = useState(() => loadCollectionTokens())
  const [envOverrides, setEnvOverrides] = useState(() => loadEnvOverrides())
  const [importedCollections, setImportedCollections] = useState<StoredCollection[]>(
    () => loadCollections(),
  )
  const [importedEnvironments, setImportedEnvironments] = useState<StoredEnvironment[]>(
    () => loadEnvironments(),
  )

  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(() =>
    loadActiveCollectionId(),
  )
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<string | null>(() =>
    loadActiveEnvironmentId(),
  )
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [showAuthorize, setShowAuthorize] = useState(false)
  const [showSuiteSettings, setShowSuiteSettings] = useState(false)
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('requests')
  const [envDraft, setEnvDraft] = useState<{
    environmentId: string
    variables: Record<string, string>
  } | null>(null)
  const [savingEnv, setSavingEnv] = useState(false)
  const [envSaveError, setEnvSaveError] = useState<string | null>(null)
  const [activeAuthorizationId, setActiveAuthorizationId] = useState<string | null>(null)
  const [creatingAuthorization, setCreatingAuthorization] = useState(false)
  const [authDraft, setAuthDraft] = useState<{
    key: string
    fields: AuthorizationFields
  } | null>(null)
  const [savingAuth, setSavingAuth] = useState(false)
  const [authSaveError, setAuthSaveError] = useState<string | null>(null)
  const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null)
  const [requestSavedBaseline, setRequestSavedBaseline] = useState<{
    requestId: string
    fields: RequestDraftFields
  } | null>(null)
  const [requestDraft, setRequestDraft] = useState<{
    requestId: string
    fields: RequestDraftFields
  } | null>(null)
  const [savingRequest, setSavingRequest] = useState(false)
  const [requestSaveError, setRequestSaveError] = useState<string | null>(null)
  const [requestHeaderError, setRequestHeaderError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [authorizing, setAuthorizing] = useState(false)
  const [response, setResponse] = useState<ProxyResponse | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [scriptResult, setScriptResult] = useState<ScriptRunResult | null>(null)
  const [lastSent, setLastSent] = useState<SentRequestRecord | null>(null)
  const [treeFolderOpen, setTreeFolderOpen] = useState<Record<string, boolean>>({})

  const suitePath = suiteState?.suitePath ?? null
  const sourceLayout = suiteState?.layout === 'source'

  useEffect(() => {
    if (!suiteState?.environments.length || sourceLayout) return
    const prevMtimes = loadEnvMtimes()
    const nextMtimes = { ...prevMtimes }
    let overrides = { ...loadEnvOverrides() }
    let changed = false

    for (const env of suiteState.environments) {
      const prev = prevMtimes[env.id]
      if (prev !== undefined && prev !== env.mtimeMs && overrides[env.id]) {
        delete overrides[env.id]
        changed = true
      }
      nextMtimes[env.id] = env.mtimeMs
    }

    if (changed) {
      setEnvOverrides(overrides)
      saveEnvOverrides(overrides)
    }
    saveEnvMtimes(nextMtimes)
  }, [suiteState?.revision, suiteState?.environments, sourceLayout])

  const suiteGroups = suiteState?.groups ?? []

  useEffect(() => {
    if (!suitePath || suiteGroups.length === 0) {
      setActiveGroupId(null)
      return
    }
    const stored = loadActiveGroupIdForSuite(suitePath)
    const valid = suiteGroups.some((group) => group.id === stored)
    setActiveGroupId(valid ? stored : (suiteGroups[0]?.id ?? null))
  }, [suitePath, suiteState?.revision, suiteGroups])

  const activeGroup = useMemo(
    () => suiteGroups.find((group) => group.id === activeGroupId) ?? suiteGroups[0] ?? null,
    [suiteGroups, activeGroupId],
  )

  const allCollections = useMemo((): StoredCollection[] => {
    if (suitePath && suiteState) {
      return suiteState.collections.map((c) => ({
        id: c.id,
        name: c.name,
        raw: c.raw,
        accessToken: collectionTokens[c.id],
      }))
    }
    return importedCollections.map((c) => ({
      ...c,
      accessToken: collectionTokens[c.id] ?? c.accessToken,
    }))
  }, [suitePath, suiteState, collectionTokens, importedCollections])

  const allEnvironments = useMemo((): StoredEnvironment[] => {
    if (suitePath && suiteState) {
      return suiteState.environments.map((e) => ({
        id: e.id,
        name: e.name,
        variables: { ...e.variables, ...(envOverrides[e.id] ?? {}) },
      }))
    }
    return importedEnvironments.map((e) => ({
      ...e,
      variables: { ...e.variables, ...(envOverrides[e.id] ?? {}) },
    }))
  }, [suitePath, suiteState, sourceLayout, envOverrides, importedEnvironments])

  const collections = useMemo((): StoredCollection[] => {
    if (!activeGroup) return allCollections
    return filterByGroup(allCollections, activeGroup.collections)
  }, [allCollections, activeGroup])

  const environments = useMemo((): StoredEnvironment[] => {
    if (!activeGroup) return allEnvironments
    return filterByGroup(allEnvironments, activeGroup.environments)
  }, [allEnvironments, activeGroup])

  const authorizations = useMemo(
    () => suiteState?.authorizations ?? [],
    [suiteState?.authorizations],
  )
  const visibleAuthorizations = useMemo(
    () => authorizationsForApplicationGroup(authorizations, suiteGroups, activeGroup),
    [authorizations, suiteGroups, activeGroup],
  )
  const authorizationCollectionKeyRef = useRef<string | null>(null)
  const authorizationGroupKeyRef = useRef<string | null>(null)
  const activeAuthorization = useMemo(
    () => authorizations.find((entry) => entry.id === activeAuthorizationId) ?? null,
    [authorizations, activeAuthorizationId],
  )
  const authorizationSelectOptions = useMemo(() => {
    if (!activeAuthorization) return visibleAuthorizations
    if (visibleAuthorizations.some((entry) => entry.id === activeAuthorization.id)) {
      return visibleAuthorizations
    }
    return [...visibleAuthorizations, activeAuthorization].sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    )
  }, [visibleAuthorizations, activeAuthorization])
  const authSelectValue = useMemo(() => {
    if (creatingAuthorization) return ''
    const id = activeAuthorizationId ?? ''
    if (authorizationSelectOptions.some((entry) => entry.id === id)) return id
    return authorizationSelectOptions[0]?.id ?? ''
  }, [creatingAuthorization, activeAuthorizationId, authorizationSelectOptions])
  const authEditorKey = creatingAuthorization ? 'new' : (activeAuthorizationId ?? '')
  const authBaseline = creatingAuthorization
    ? blankAuthorizationFields()
    : activeAuthorization
      ? authorizationFieldsOf(activeAuthorization)
      : blankAuthorizationFields()
  const authEditorFields =
    authDraft && authDraft.key === authEditorKey ? authDraft.fields : authBaseline
  const authDirty =
    authDraft !== null &&
    authDraft.key === authEditorKey &&
    !authorizationFieldsEqual(authBaseline, authDraft.fields)
  const authNameConflict = useMemo(() => {
    if (!authDraft) return null
    return authorizationSaveConflict(
      authDraft.fields.name,
      authorizations,
      creatingAuthorization ? null : activeAuthorization?.sourceFile ?? null,
    )
  }, [authDraft, authorizations, creatingAuthorization, activeAuthorization])
  const savedAuthorization = creatingAuthorization ? null : activeAuthorization

  const openExistingAuthorizationForName = useCallback(
    (name: string) => {
      const existing = findAuthorizationByYamlPath(name, authorizations)
      if (!existing) return
      setCreatingAuthorization(false)
      setAuthDraft(null)
      setAuthSaveError(null)
      setActiveAuthorizationId(authorizationIdForSource(existing.sourceFile))
    },
    [authorizations],
  )

  const visibleTestUserFolders = useMemo(() => {
    const folders = suiteState?.testUsers ?? []
    if (!activeGroup) return folders
    return filterTestUserFolders(folders, activeGroup.testUserFolders)
  }, [suiteState?.testUsers, activeGroup])

  const activeEnvironmentSourceFile = useMemo(() => {
    if (!activeEnvironmentId || !suiteState) return null
    return suiteState.environments.find((e) => e.id === activeEnvironmentId)?.sourceFile ?? null
  }, [activeEnvironmentId, suiteState])

  const persistEnvironmentDisk = useCallback(
    async (variables: Record<string, string>) => {
      if (!sourceLayout || !activeEnvironmentSourceFile) return
      try {
        const next = await persistEnvironmentToDisk(activeEnvironmentSourceFile, variables)
        applySuiteState(next)
      } catch (e) {
        setSendError(e instanceof Error ? e.message : String(e))
        throw e
      }
    },
    [activeEnvironmentSourceFile, applySuiteState, sourceLayout],
  )

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === activeCollectionId) ?? collections[0],
    [collections, activeCollectionId],
  )

  const collectionOAuthFields = useMemo(() => {
    if (!activeCollection) return null
    return authorizationFieldsFromCollection(activeCollection.raw, activeCollection.name)
  }, [activeCollection])

  useEffect(() => {
    if (creatingAuthorization) return
    if (!suitePath) {
      setActiveAuthorizationId(null)
      return
    }
    const collectionKey = `${activeGroupId ?? ''}:${activeCollection?.name ?? ''}`
    const collectionChanged = authorizationCollectionKeyRef.current !== collectionKey
    authorizationCollectionKeyRef.current = collectionKey

    const groupKey = activeGroupId ?? ''
    const groupChanged = authorizationGroupKeyRef.current !== groupKey
    authorizationGroupKeyRef.current = groupKey

    const collectionName = activeCollection?.name
    const mappedName =
      (collectionChanged || groupChanged) && collectionName
        ? (activeGroup?.collectionAuthorizations?.[collectionName] ?? null)
        : null
    const storedScope = loadActiveAuthorizationIdForScope(suitePath, activeGroupId)
    const storedSuite = loadActiveAuthorizationIdForSuite(suitePath)
    const picked = pickAuthorizationId(visibleAuthorizations, {
      preferredId: storedScope ?? storedSuite,
      mappedAuthorizationName: mappedName,
      allItems: authorizations,
    })
    const groupScoped = (activeGroup?.authorizations?.length ?? 0) > 0
    const resolveNext = (current: string | null): string | null => {
      if ((collectionChanged || groupChanged) && picked) return picked
      if (
        current &&
        authorizations.some((entry) => entry.id === current) &&
        (!groupScoped || visibleAuthorizations.some((entry) => entry.id === current))
      ) {
        return current
      }
      if (picked) return picked
      return visibleAuthorizations[0]?.id ?? null
    }
    setActiveAuthorizationId((current) => {
      const next = resolveNext(current)
      return next === current ? current : next
    })
  }, [
    suitePath,
    authorizations,
    visibleAuthorizations,
    activeGroup,
    activeGroupId,
    activeCollection?.name,
    creatingAuthorization,
  ])

  useEffect(() => {
    if (creatingAuthorization || !authSelectValue || authSelectValue === activeAuthorizationId) {
      return
    }
    setActiveAuthorizationId(authSelectValue)
  }, [authSelectValue, activeAuthorizationId, creatingAuthorization])

  useEffect(() => {
    if (creatingAuthorization || !suitePath || !activeAuthorizationId) return
    saveActiveAuthorizationIdForScope(suitePath, activeGroupId, activeAuthorizationId)
    saveActiveAuthorizationIdForSuite(suitePath, activeAuthorizationId)
  }, [
    activeAuthorizationId,
    activeGroupId,
    creatingAuthorization,
    suitePath,
  ])

  const activeEnvironment = useMemo(
    () => environments.find((e) => e.id === activeEnvironmentId) ?? environments[0],
    [environments, activeEnvironmentId],
  )

  const leaves = useMemo(
    () => (activeCollection ? flattenRequests(activeCollection.raw.item) : []),
    [activeCollection],
  )

  const selectedLeaf = useMemo(
    () => leaves.find((l) => l.id === selectedRequestId) ?? null,
    [leaves, selectedRequestId],
  )

  const savedEnvVars = activeEnvironment?.variables ?? {}

  const applyAuthorizedEnvPatches = useCallback(
    (patches: Record<string, string>) => {
      if (!activeEnvironment || Object.keys(patches).length === 0) return
      setEnvOverrides((prev) => {
        const next = {
          ...prev,
          [activeEnvironment.id]: {
            ...(prev[activeEnvironment.id] ?? {}),
            ...patches,
          },
        }
        saveEnvOverrides(next)
        return next
      })
      setEnvDraft((current) => {
        if (current?.environmentId !== activeEnvironment.id) return current
        return { ...current, variables: { ...current.variables, ...patches } }
      })
      if (sourceLayout && activeEnvironmentSourceFile) {
        void persistEnvironmentDisk(patches)
      }
    },
    [activeEnvironment, activeEnvironmentSourceFile, persistEnvironmentDisk, sourceLayout],
  )

  const applyAuthorizedEnvToken = useCallback(
    (envKey: string, token: string) => {
      applyAuthorizedEnvPatches({ [envKey]: stripBearerPrefix(token) })
    },
    [applyAuthorizedEnvPatches],
  )

  const editorVars =
    envDraft && activeEnvironment && envDraft.environmentId === activeEnvironment.id
      ? envDraft.variables
      : savedEnvVars
  const envDirty =
    envDraft !== null &&
    activeEnvironment !== undefined &&
    envDraft.environmentId === activeEnvironment.id &&
    isEnvironmentDraftDirty(savedEnvVars, envDraft.variables)

  const requestEditorFields = useMemo(() => {
    if (!selectedLeaf) return null
    if (requestDraft && requestDraft.requestId === selectedLeaf.id) return requestDraft.fields
    if (requestSavedBaseline && requestSavedBaseline.requestId === selectedLeaf.id) {
      return requestSavedBaseline.fields
    }
    return savedRequestFields(selectedLeaf.item)
  }, [selectedLeaf, requestDraft, requestSavedBaseline])

  const requestDirty = useMemo(() => {
    if (!requestEditorFields || !requestSavedBaseline || !selectedLeaf) return false
    if (requestSavedBaseline.requestId !== selectedLeaf.id) return false
    return isRequestDraftDirty(requestSavedBaseline.fields, requestEditorFields)
  }, [requestEditorFields, requestSavedBaseline, selectedLeaf])

  const previewLeaf = useMemo(() => {
    if (!selectedLeaf || !requestEditorFields) return null
    try {
      const parsedHeaders = parseHeaderText(requestEditorFields.headersText)
      return {
        ...selectedLeaf,
        item: applyRequestFieldsToItem(selectedLeaf.item, requestEditorFields, parsedHeaders),
      }
    } catch {
      return null
    }
  }, [selectedLeaf, requestEditorFields])

  const requestPreview = useMemo(() => {
    if (!activeCollection || !previewLeaf) return null
    try {
      return buildOutgoingRequest(activeCollection, previewLeaf, savedEnvVars)
    } catch {
      return null
    }
  }, [activeCollection, previewLeaf, savedEnvVars])

  const secretKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const k of Object.keys(editorVars)) {
      if (isSecretEnvironmentKey(k)) keys.add(k)
    }
    return keys
  }, [editorVars])

  const hasAuthorization = savedAuthorization !== null

  const authorizeTokenPreview = useMemo(() => {
    if (!savedAuthorization) return null
    const targets = authorizationTokenTargets(
      savedAuthorization.grant,
      savedAuthorization.tokenEnvKey,
    )
    const collectionToken =
      activeCollection?.id != null
        ? (activeCollection.accessToken ?? collectionTokens[activeCollection.id])
        : undefined
    return readAuthorizationTokenPreview(targets, editorVars, collectionToken)
  }, [
    activeCollection?.accessToken,
    activeCollection?.id,
    collectionTokens,
    editorVars,
    savedAuthorization,
  ])

  const authorizeTokenHint = useMemo(() => {
    if (!authorizeTokenPreview) return null
    return jwtPayloadSummary(authorizeTokenPreview)
  }, [authorizeTokenPreview])

  const authorizePanelGrantType = savedAuthorization?.grant ?? null

  useEffect(() => {
    if (activeCollection && !activeCollectionId) {
      setActiveCollectionId(activeCollection.id)
    }
  }, [activeCollection, activeCollectionId])

  useEffect(() => {
    if (collections.length === 0) return
    if (activeCollectionId && collections.some((c) => c.id === activeCollectionId)) return
    const nextId = pickDefaultId(collections, activeCollectionId)
    if (nextId) {
      setActiveCollectionId(nextId)
      saveActiveCollectionId(nextId)
      setSelectedRequestId(null)
      clearRequestDraft()
    }
  }, [collections, activeCollectionId])

  useEffect(() => {
    if (environments.length === 0) return
    const scoped =
      loadActiveEnvironmentIdForScope(suitePath, activeGroupId) ?? loadActiveEnvironmentId()
    if (scoped && environments.some((e) => e.id === scoped) && scoped !== activeEnvironmentId) {
      setActiveEnvironmentId(scoped)
      setEnvDraft(null)
      setEnvSaveError(null)
      return
    }
    if (activeEnvironmentId && environments.some((e) => e.id === activeEnvironmentId)) return
    const nextId = pickDefaultId(environments, scoped ?? activeEnvironmentId)
    if (nextId) {
      setActiveEnvironmentId(nextId)
      saveActiveEnvironmentId(nextId)
      saveActiveEnvironmentIdForScope(suitePath, activeGroupId, nextId)
      setEnvDraft(null)
      setEnvSaveError(null)
    }
  }, [environments, activeEnvironmentId, suitePath, activeGroupId])

  useEffect(() => {
    if (!activeCollectionId) {
      setTreeFolderOpen({})
      return
    }
    setTreeFolderOpen(loadCollectionTreeFolderState(activeCollectionId))
  }, [activeCollectionId])

  useEffect(() => {
    if (!selectedRequestId || !activeCollection) {
      setRequestSavedBaseline(null)
      return
    }
    const leaf = flattenRequests(activeCollection.raw.item).find(
      (entry) => entry.id === selectedRequestId,
    )
    if (!leaf) {
      setRequestSavedBaseline(null)
      return
    }
    const fields = savedRequestFields(leaf.item)
    if (!fields) {
      setRequestSavedBaseline(null)
      return
    }
    setRequestSavedBaseline({ requestId: selectedRequestId, fields })
  }, [selectedRequestId, activeCollection?.id])

  const updateCollectionToken = useCallback((token: string | undefined) => {
    if (!activeCollection) return
    const next = { ...loadCollectionTokens() }
    if (token) next[activeCollection.id] = token
    else delete next[activeCollection.id]
    setCollectionTokens(next)
    saveCollectionTokens(next)
  }, [activeCollection])

  const onImportCollection = async (file: File) => {
    let raw: PostmanCollectionFile
    try {
      raw = JSON.parse(await file.text()) as PostmanCollectionFile
    } catch (e) {
      setSendError(
        e instanceof Error ? e.message : 'Could not parse collection JSON.',
      )
      return
    }
    if (!raw.info?.name) {
      setSendError('Collection JSON is missing info.name.')
      return
    }
    const id = collectionIdFromFile(raw)
    const entry: StoredCollection = {
      id,
      name: raw.info.name,
      raw,
      accessToken: collectionTokens[id],
    }
    const next = [...importedCollections.filter((c) => c.id !== id), entry]
    setImportedCollections(next)
    saveCollections(next)
    setActiveCollectionId(id)
    saveActiveCollectionId(id)
    setSelectedRequestId(null)
    clearRequestDraft()
  }

  const onImportEnvironment = async (file: File) => {
    let raw: PostmanEnvironmentFile
    try {
      raw = JSON.parse(await file.text()) as PostmanEnvironmentFile
    } catch (e) {
      setSendError(
        e instanceof Error ? e.message : 'Could not parse environment JSON.',
      )
      return
    }
    if (!raw.name) {
      setSendError('Environment JSON is missing name.')
      return
    }
    const id = environmentIdFromFile(raw.name, raw.id)
    const entry: StoredEnvironment = {
      id,
      name: raw.name,
      variables: parseEnvironmentFile(raw),
    }
    const next = [...importedEnvironments.filter((e) => e.id !== id), entry]
    setImportedEnvironments(next)
    saveEnvironments(next)
    setActiveEnvironmentId(id)
    saveActiveEnvironmentId(id)
    saveActiveEnvironmentIdForScope(null, null, id)
  }

  const onEnvChange = (key: string, value: string) => {
    if (!activeEnvironment) return
    setEnvSaveError(null)
    setEnvDraft({
      environmentId: activeEnvironment.id,
      variables: { ...editorVars, [key]: value },
    })
  }

  const onEnvAdd = (key: string, value: string) => {
    if (!activeEnvironment) return
    setEnvSaveError(null)
    setEnvDraft({
      environmentId: activeEnvironment.id,
      variables: { ...editorVars, [key]: value },
    })
  }

  const selectEnvironment = (id: string) => {
    setActiveEnvironmentId(id)
    saveActiveEnvironmentId(id)
    saveActiveEnvironmentIdForScope(suitePath, activeGroupId, id)
    setEnvDraft(null)
    setEnvSaveError(null)
  }

  const onTreeFolderOpenChange = useCallback(
    (folderId: string, open: boolean) => {
      if (!activeCollectionId) return
      setTreeFolderOpen((current) => {
        const next = { ...current, [folderId]: open }
        saveCollectionTreeFolderState(activeCollectionId, next)
        return next
      })
    },
    [activeCollectionId],
  )

  const selectAuthorization = (id: string) => {
    if (id !== activeAuthorizationId) {
      setAuthDraft(null)
      setAuthSaveError(null)
    }
    setActiveAuthorizationId(id)
    setCreatingAuthorization(false)
  }

  const applyCollectionOAuthToDraft = () => {
    if (!collectionOAuthFields || creatingAuthorization || !activeAuthorization) return
    setAuthSaveError(null)
    setAuthDraft({
      key: authEditorKey,
      fields: {
        ...collectionOAuthFields,
        name: activeAuthorization.name,
        clientSecret: activeAuthorization.clientSecret,
      },
    })
  }

  const onAuthorizationChange = (fields: AuthorizationFields) => {
    setAuthSaveError(null)
    setAuthDraft({ key: authEditorKey, fields })
  }

  const clearRequestDraft = () => {
    setRequestDraft(null)
    setRequestSaveError(null)
    setRequestHeaderError(null)
  }

  const selectRequest = (id: string) => {
    setSelectedRequestId(id)
    clearRequestDraft()
  }

  const selectCollection = (id: string) => {
    setActiveCollectionId(id)
    saveActiveCollectionId(id)
    setSelectedRequestId(null)
    clearRequestDraft()
  }

  const selectGroup = (groupId: string) => {
    if (groupId === (activeGroupId ?? '')) return
    const group = suiteGroups.find((entry) => entry.id === groupId)
    if (!group) return
    setCreatingAuthorization(false)
    setAuthDraft(null)
    setAuthSaveError(null)
    setActiveGroupId(groupId)
    saveActiveGroupIdForSuite(suitePath, groupId)
    const nextCollections = filterByGroup(allCollections, group.collections)
    const nextEnvironments = filterByGroup(allEnvironments, group.environments)
    const nextCollectionId = pickDefaultId(nextCollections, activeCollectionId)
    const storedEnv = loadActiveEnvironmentIdForScope(suitePath, groupId)
    const nextEnvironmentId = pickDefaultId(nextEnvironments, storedEnv ?? activeEnvironmentId)
    if (nextCollectionId) selectCollection(nextCollectionId)
    if (nextEnvironmentId) selectEnvironment(nextEnvironmentId)
  }

  const applyEnvironmentLeave = (leave: PendingEnvironmentLeave) => {
    if (leave.kind === 'tab') {
      setWorkspaceTab(leave.tab)
      return
    }
    selectEnvironment(leave.id)
  }

  const applyRequestLeave = (leave: PendingRequestLeave) => {
    if (leave.kind === 'tab') {
      setWorkspaceTab(leave.tab)
      return
    }
    if (leave.kind === 'collection') {
      selectCollection(leave.id)
      return
    }
    selectRequest(leave.id)
  }

  const onRequestFieldsChange = (fields: RequestDraftFields) => {
    if (!selectedLeaf) return
    setRequestSaveError(null)
    setRequestDraft({ requestId: selectedLeaf.id, fields })
  }

  const saveEnvironment = async (): Promise<boolean> => {
    if (!activeEnvironment || !envDraft || envDraft.environmentId !== activeEnvironment.id) {
      return true
    }
    const environmentId = activeEnvironment.id
    const snapshot = envDraft.variables
    setSavingEnv(true)
    setEnvSaveError(null)
    try {
      if (sourceLayout) {
        if (!activeEnvironmentSourceFile) {
          throw new Error('This environment has no source file.')
        }
        const next = await persistEnvironmentToDisk(
          activeEnvironmentSourceFile,
          snapshot,
        )
        applySuiteState(next)
      } else if (suitePath && suiteState) {
        const base =
          suiteState.environments.find((env) => env.id === activeEnvironment.id)?.variables ??
          {}
        const overlay: Record<string, string> = {}
        for (const [key, value] of Object.entries(snapshot)) {
          if (base[key] !== value) overlay[key] = value
        }
        const nextOverrides = { ...envOverrides }
        if (Object.keys(overlay).length === 0) delete nextOverrides[activeEnvironment.id]
        else nextOverrides[activeEnvironment.id] = overlay
        setEnvOverrides(nextOverrides)
        saveEnvOverrides(nextOverrides)
      } else {
        const next = importedEnvironments.map((env) =>
          env.id === activeEnvironment.id
            ? { ...env, variables: { ...snapshot } }
            : env,
        )
        setImportedEnvironments(next)
        saveEnvironments(next)
      }
      setEnvDraft((current) => {
        if (!current || current.environmentId !== environmentId) return current
        if (isEnvironmentDraftDirty(snapshot, current.variables)) return current
        return null
      })
      return true
    } catch (e) {
      setEnvSaveError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setSavingEnv(false)
    }
  }

  const saveRequest = async (): Promise<boolean> => {
    if (
      !activeCollection ||
      !selectedLeaf ||
      !requestEditorFields ||
      !requestDirty ||
      requestSavedBaseline?.requestId !== selectedLeaf.id
    ) {
      return true
    }

    let parsedHeaders: Record<string, string>
    try {
      parsedHeaders = parseHeaderText(requestEditorFields.headersText)
    } catch (e) {
      setRequestSaveError(e instanceof Error ? e.message : String(e))
      return false
    }

    const snapshot = requestEditorFields
    const sourceFile = selectedLeaf.item.sourceFile
    const requestId = selectedLeaf.id
    setSavingRequest(true)
    setRequestSaveError(null)
    try {
      if (sourceLayout) {
        if (!sourceFile) throw new Error('This request has no source file.')
        const next = await persistRequestToDisk({
          sourceFile,
          method: snapshot.method,
          url: snapshot.url,
          headers: parsedHeaders,
          body: snapshot.body,
        })
        applySuiteState(next)
      } else if (!suitePath) {
        const nextItem = applyRequestFieldsToItem(selectedLeaf.item, snapshot, parsedHeaders)
        const nextRaw = {
          ...activeCollection.raw,
          item: replaceItemAtPath(activeCollection.raw.item, selectedLeaf.path, nextItem),
        }
        const nextCollections = importedCollections.map((collection) =>
          collection.id === activeCollection.id ? { ...collection, raw: nextRaw } : collection,
        )
        setImportedCollections(nextCollections)
        saveCollections(nextCollections)
      } else {
        throw new Error('This request cannot be saved.')
      }
      setRequestSavedBaseline({ requestId, fields: snapshot })
      setRequestDraft((current) => {
        if (!current || current.requestId !== requestId) return current
        if (!requestFieldsEqual(snapshot, current.fields)) return current
        return null
      })
      return true
    } catch (e) {
      setRequestSaveError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setSavingRequest(false)
    }
  }

  const saveAuthorization = async (): Promise<boolean> => {
    if (!authDirty || !authDraft) return true
    const snapshot = normalizedAuthorizationFields(authDraft.fields)
    const key = authDraft.key
    if (!snapshot.name) {
      setAuthSaveError('Name is required.')
      return false
    }
    const conflict = authorizationSaveConflict(
      snapshot.name,
      authorizations,
      creatingAuthorization ? null : activeAuthorization?.sourceFile,
    )
    if (conflict) {
      setAuthSaveError(conflict)
      return false
    }
    setSavingAuth(true)
    setAuthSaveError(null)
    try {
      if (!sourceLayout) {
        throw new Error('Saving an authorization requires a source directory suite.')
      }
      if (creatingAuthorization) {
        const next = await createAuthorization(snapshot)
        applySuiteState(next)
        const id = authorizationIdForSource(authorizationYamlPath(snapshot.name))
        setActiveAuthorizationId(id)
        saveActiveAuthorizationIdForSuite(suitePath, id)
        setCreatingAuthorization(false)
        setAuthDraft((current) => {
          if (!current || current.key !== key) return current
          if (!authorizationFieldsEqual(normalizedAuthorizationFields(current.fields), snapshot)) {
            return { key: id, fields: current.fields }
          }
          return null
        })
      } else {
        const sourceFile = activeAuthorization?.sourceFile
        if (!sourceFile) throw new Error('This authorization has no source file.')
        const next = await updateAuthorization(sourceFile, snapshot)
        applySuiteState(next)
        setAuthDraft((current) => {
          if (!current || current.key !== key) return current
          if (!authorizationFieldsEqual(normalizedAuthorizationFields(current.fields), snapshot)) {
            return current
          }
          return null
        })
      }
      return true
    } catch (error) {
      setAuthSaveError(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      setSavingAuth(false)
    }
  }

  const applyAuthorizationLeave = (leave: PendingAuthorizationLeave) => {
    setAuthDraft(null)
    setAuthSaveError(null)
    if (leave.kind === 'tab') {
      setCreatingAuthorization(false)
      setWorkspaceTab(leave.tab)
      return
    }
    if (leave.kind === 'new') {
      setCreatingAuthorization(true)
      return
    }
    selectAuthorization(leave.id)
  }

  const requestWorkspaceTab = (tab: WorkspaceTab) => {
    if (savingEnv || savingRequest || savingAuth || tab === workspaceTab) return
    if (envDirty && workspaceTab === 'environment') {
      setPendingLeave({ type: 'environment', action: { kind: 'tab', tab } })
      return
    }
    if (requestDirty && workspaceTab === 'requests') {
      setPendingLeave({ type: 'request', action: { kind: 'tab', tab } })
      return
    }
    if (authDirty && workspaceTab === 'authorize') {
      setPendingLeave({ type: 'authorization', action: { kind: 'tab', tab } })
      return
    }
    if (workspaceTab === 'environment') {
      setEnvDraft(null)
      setEnvSaveError(null)
    }
    if (workspaceTab === 'requests') {
      clearRequestDraft()
    }
    if (workspaceTab === 'authorize') {
      setAuthDraft(null)
      setAuthSaveError(null)
      setCreatingAuthorization(false)
    }
    setWorkspaceTab(tab)
  }

  const requestAuthorization = (id: string) => {
    if (savingAuth || !id || (id === activeAuthorizationId && !creatingAuthorization)) return
    if (authDirty) {
      setPendingLeave({ type: 'authorization', action: { kind: 'authorization', id } })
      return
    }
    selectAuthorization(id)
  }

  const requestNewAuthorization = () => {
    if (savingAuth || !sourceLayout || creatingAuthorization) return
    if (authDirty) {
      setPendingLeave({ type: 'authorization', action: { kind: 'new' } })
      return
    }
    setCreatingAuthorization(true)
    setAuthDraft(null)
    setAuthSaveError(null)
  }

  const requestEnvironment = (id: string) => {
    if (savingEnv || id === (activeEnvironment?.id ?? '')) return
    if (envDirty) {
      setPendingLeave({ type: 'environment', action: { kind: 'environment', id } })
      return
    }
    selectEnvironment(id)
  }

  const requestSelectRequest = (id: string) => {
    if (savingRequest || id === (selectedRequestId ?? '')) return
    if (requestDirty) {
      setPendingLeave({ type: 'request', action: { kind: 'request', id } })
      return
    }
    selectRequest(id)
  }

  const requestCollection = (id: string) => {
    if (savingRequest || id === (activeCollection?.id ?? '')) return
    if (requestDirty) {
      setPendingLeave({ type: 'request', action: { kind: 'collection', id } })
      return
    }
    selectCollection(id)
  }

  const onAuthorize = async () => {
    if (!activeCollection) {
      setSendError('Select a collection before authorizing.')
      return
    }
    if (!savedAuthorization) {
      setSendError(
        'No authorization configuration is active. Open the Authorize tab, pick a configuration for this application, and save it.',
      )
      return
    }
    const collectionVars = requestCollectionVars
    const envForAuth =
      envDraft && activeEnvironment && envDraft.environmentId === activeEnvironment.id
        ? envDraft.variables
        : savedEnvVars
    const fields =
      authDraft && authDraft.key === authEditorKey
        ? authDraft.fields
        : authorizationFieldsOf(savedAuthorization)
    const targets = authorizationTokenTargets(fields.grant, fields.tokenEnvKey)

    if (fields.grant === 'authorization_code') {
      const settings = readAuthorizationCodeFromFields(fields, envForAuth, collectionVars)
      if (!settings) {
        setSendError(
          'Could not build the browser sign-in. Set the authorize URL, token URL, client id, and redirect URI.',
        )
        return
      }
      setAuthorizing(true)
      setSendError(null)
      try {
        const res = await fetch('/api/oauth/authorization-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(settings),
        })
        const payload = (await res.json()) as { accessToken?: string; error?: string }
        if (!res.ok || !payload.accessToken) {
          throw new Error(payload.error || `Sign-in failed (${res.status})`)
        }
        const envKey = targets.envKeys[0]
        if (envKey) {
          applyAuthorizedEnvToken(envKey, payload.accessToken)
        } else if (targets.usesCollectionToken) {
          updateCollectionToken(payload.accessToken)
        }
      } catch (e) {
        setSendError(e instanceof Error ? e.message : String(e))
      } finally {
        setAuthorizing(false)
      }
      return
    }
    let spec
    try {
      spec = buildClientCredentialsFromFieldsOrThrow(fields, envForAuth, collectionVars)
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
      return
    }
    setAuthorizing(true)
    setSendError(null)
    try {
      const tokenRes = await sendThroughProxy(spec.tokenRequest)
      if (tokenRes.status < 200 || tokenRes.status >= 300) {
        throw new Error(clientCredentialsTokenError(tokenRes.status, tokenRes.body))
      }
      const token = extractAccessToken(tokenRes.body)
      if (!token) {
        throw new Error(`Token response did not include access_token: ${tokenRes.body}`)
      }
      const envKey = targets.envKeys[0]
      if (envKey) applyAuthorizedEnvToken(envKey, token)
      if (targets.usesCollectionToken) updateCollectionToken(token)
      if (targets.mirrorEnvKey && targets.mirrorEnvKey !== envKey) {
        applyAuthorizedEnvToken(targets.mirrorEnvKey, token)
      }
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
    } finally {
      setAuthorizing(false)
    }
  }

  const patchEnvironmentFromScript = useCallback(
    (patched: Record<string, string>) => {
      if (!activeEnvironment) return
      const changed = Object.keys(patched).some((k) => patched[k] !== savedEnvVars[k])
      if (!changed) return

      if (sourceLayout) {
        void persistEnvironmentDisk(patched)
        setEnvDraft((current) => {
          if (current?.environmentId !== activeEnvironment.id) return current
          const variables = { ...current.variables }
          for (const [key, value] of Object.entries(patched)) {
            if (savedEnvVars[key] !== value) variables[key] = value
          }
          return { ...current, variables }
        })
        return
      }

      if (suitePath) {
        const nextOverrides = {
          ...envOverrides,
          [activeEnvironment.id]: {
            ...(envOverrides[activeEnvironment.id] ?? {}),
            ...Object.fromEntries(
              Object.entries(patched).filter(([k, v]) => v !== savedEnvVars[k]),
            ),
          },
        }
        setEnvOverrides(nextOverrides)
        saveEnvOverrides(nextOverrides)
        return
      }

      const next = importedEnvironments.map((e) =>
        e.id === activeEnvironment.id
          ? { ...e, variables: { ...e.variables, ...patched } }
          : e,
      )
      setImportedEnvironments(next)
      saveEnvironments(next)
    },
    [
      activeEnvironment,
      savedEnvVars,
      envOverrides,
      importedEnvironments,
      persistEnvironmentDisk,
      sourceLayout,
      suitePath,
    ],
  )

  const requestCollectionVars = useMemo(
    () => collectionVariablesToMap(activeCollection?.raw.variable),
    [activeCollection],
  )

  const substituteTemplate = useCallback(
    (value: string) => substitute(value, savedEnvVars, requestCollectionVars),
    [savedEnvVars, requestCollectionVars],
  )

  const onSend = async (request: OutgoingRequest) => {
    if (!activeCollection || !selectedLeaf || !requestPreview) return
    const sentAt = Date.now()
    const context = {
      requestName: selectedLeaf.name,
      collectionName: activeCollection.name,
      environmentName: activeEnvironment?.name ?? '(no environment)',
    }
    let outgoing = request
    const recordBase = {
      sentAt,
      ...context,
      outgoing,
      response: null as ProxyResponse | null,
      sendError: null as string | null,
      scriptResult: null as ScriptRunResult | null,
    }
    setSending(true)
    setSendError(null)
    setResponse(null)
    setScriptResult(null)
    try {
      let envForSend =
        envDraft && activeEnvironment && envDraft.environmentId === activeEnvironment.id
          ? { ...savedEnvVars, ...envDraft.variables }
          : { ...savedEnvVars }
      const prerequestLines = collectPrerequestScripts(
        selectedLeaf.item.event,
        activeCollection.raw.event,
      )
      let headerPatches: Record<string, string> = {}
      if (prerequestLines.length) {
        const pre = runPrerequestScripts(prerequestLines, envForSend)
        envForSend = pre.envPatches
        headerPatches = { ...headerPatches, ...pre.headerPatches }
        const envDelta = Object.fromEntries(
          Object.entries(envForSend).filter(([key, value]) => value !== savedEnvVars[key]),
        )
        if (Object.keys(envDelta).length > 0) {
          patchEnvironmentFromScript(envDelta)
        }
      }

      if (previewLeaf && requestEditorFields) {
        const substituteForSend = (value: string) =>
          substitute(value, envForSend, requestCollectionVars)
        const resolved = buildOutgoingRequest(activeCollection, previewLeaf, envForSend)
        outgoing = outgoingFromEditor(resolved, requestEditorFields, substituteForSend)
      }

      if (Object.keys(headerPatches).length > 0) {
        outgoing = {
          ...outgoing,
          headers: { ...outgoing.headers, ...headerPatches },
        }
      }

      canonicalizeAuthorizationHeader(outgoing.headers)

      assertNoEmptyUrlPathSegments(outgoing.url)
      const authorization = authorizationHeaderValue(outgoing.headers)
      if (!authorization?.startsWith('Bearer ')) {
        if (selectedLeaf.item.request?.auth?.type === 'bearer') {
          throw new Error(
            'Bearer token is missing. Authorize, or set the token on the active environment.',
          )
        }
      }

      recordBase.outgoing = outgoing
      const proxyRes = await sendThroughProxy(outgoing)
      setResponse(proxyRes)

      const testLines = collectTestScripts(
        selectedLeaf.item.event,
        activeCollection.raw.event,
      )
      const result = runTestScripts(testLines, proxyRes, envForSend)
      setScriptResult(result)
      patchEnvironmentFromScript(
        Object.fromEntries(
          Object.entries(result.envPatches).filter(
            ([key, value]) => value !== envForSend[key],
          ),
        ),
      )
      setLastSent({ ...recordBase, response: proxyRes, scriptResult: result })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      setSendError(message)
      setLastSent({ ...recordBase, sendError: message })
    } finally {
      setSending(false)
    }
  }

  const emptyMessage = suitePath
    ? (suiteState?.error ?? 'No collections in source directory.')
  : 'Set a source directory or import a collection.'

  return (
    <div className="app-shell">
      <header className="top-bar">
        <h1>Request Client</h1>
        <div className="selectors">
          {suiteGroups.length > 0 && (
            <label>
              Application
              <select
                value={activeGroup?.id ?? ''}
                onChange={(e) => selectGroup(e.target.value)}
              >
                {suiteGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Collection
            <select
              value={activeCollection?.id ?? ''}
              onChange={(e) => requestCollection(e.target.value)}
            >
              {collections.length === 0 ? (
                <option value="">
                  {activeGroup
                    ? `No collections in ${activeGroup.name}`
                    : emptyMessage}
                </option>
              ) : (
                collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </label>
          <label>
            Environment
            <select
              value={activeEnvironment?.id ?? ''}
              onChange={(e) => requestEnvironment(e.target.value)}
            >
              {environments.length === 0 ? (
                <option value="">
                  {activeGroup
                    ? `No environments in ${activeGroup.name}`
                    : 'No environments loaded'}
                </option>
              ) : (
                environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="secondary"
            onClick={() => setShowSuiteSettings(true)}
            title={suitePath ?? 'Not configured'}
          >
            Suite folder
          </button>
          {!suitePath && (
            <>
              <label className="file-btn">
                Import collection
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void onImportCollection(f)
                    e.target.value = ''
                  }}
                />
              </label>
              <label className="file-btn">
                Import environment
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void onImportEnvironment(f)
                    e.target.value = ''
                  }}
                />
              </label>
            </>
          )}
          <button
            type="button"
            className="secondary"
            disabled={!activeCollection}
            onClick={() => setShowAuthorize(true)}
          >
            Authorize
          </button>
        </div>
        {suitePath && (
          <p className="suite-path-banner muted" title={suitePath}>
            {sourceLayout ? 'Source of truth' : 'Watching'} {suitePath}
            {suiteState ? ` · rev ${suiteState.revision}` : ''}
          </p>
        )}
      </header>

      <div className="app-tabs" role="tablist" aria-label="Workspace">
        <button
          type="button"
          role="tab"
          id="tab-requests"
          aria-selected={workspaceTab === 'requests'}
          aria-controls="panel-requests"
          className={workspaceTab === 'requests' ? 'active' : ''}
          onClick={() => requestWorkspaceTab('requests')}
        >
          Requests
        </button>
        <button
          type="button"
          role="tab"
          id="tab-environment"
          aria-selected={workspaceTab === 'environment'}
          aria-controls="panel-environment"
          className={workspaceTab === 'environment' ? 'active' : ''}
          onClick={() => requestWorkspaceTab('environment')}
        >
          Environment vars
        </button>
        <button
          type="button"
          role="tab"
          id="tab-authorize"
          aria-selected={workspaceTab === 'authorize'}
          aria-controls="panel-authorize"
          className={workspaceTab === 'authorize' ? 'active' : ''}
          onClick={() => requestWorkspaceTab('authorize')}
        >
          Authorize
        </button>
        <button
          type="button"
          role="tab"
          id="tab-last-sent"
          aria-selected={workspaceTab === 'last-sent'}
          aria-controls="panel-last-sent"
          className={workspaceTab === 'last-sent' ? 'active' : ''}
          onClick={() => requestWorkspaceTab('last-sent')}
        >
          Last sent
        </button>
        <button
          type="button"
          role="tab"
          id="tab-devtools"
          aria-selected={workspaceTab === 'devtools'}
          aria-controls="panel-devtools"
          className={workspaceTab === 'devtools' ? 'active' : ''}
          onClick={() => requestWorkspaceTab('devtools')}
        >
          Dev tools
        </button>
        <button
          type="button"
          role="tab"
          id="tab-test-users"
          aria-selected={workspaceTab === 'test-users'}
          aria-controls="panel-test-users"
          className={workspaceTab === 'test-users' ? 'active' : ''}
          onClick={() => requestWorkspaceTab('test-users')}
        >
          Test users
        </button>
      </div>

      <div
        id="panel-requests"
        role="tabpanel"
        aria-labelledby="tab-requests"
        className={workspaceTab === 'requests' ? 'main-grid' : 'main-grid is-hidden'}
      >
        <aside className="sidebar">
          {activeCollection ? (
            <CollectionTree
              items={activeCollection.raw.item}
              selectedId={selectedRequestId}
              folderOpen={treeFolderOpen}
              onFolderOpenChange={onTreeFolderOpenChange}
              onSelectRequest={requestSelectRequest}
              idForPath={requestIdFromPath}
            />
          ) : (
            <p className="muted">{emptyMessage}</p>
          )}
        </aside>
        <div className="request-workspace">
          <DraftActions
            dirty={requestDirty}
            saving={savingRequest}
            error={requestSaveError}
            onSave={() => void saveRequest()}
            onCancel={() => clearRequestDraft()}
          />
          <div className="workspace request-workspace-body">
            <RequestPanel
              fields={requestEditorFields}
              resolved={requestPreview}
              sending={sending}
              disabled={savingRequest}
              headerError={requestHeaderError}
              env={savedEnvVars}
              collectionVars={requestCollectionVars}
              substituteTemplate={substituteTemplate}
              onChange={onRequestFieldsChange}
              onHeaderError={setRequestHeaderError}
              onSend={(request) => void onSend(request)}
            />
            <ResponsePanel
              response={response}
              outgoing={lastSent?.outgoing ?? null}
              error={sendError}
              scriptResult={scriptResult}
            />
          </div>
        </div>
      </div>

      <div
        id="panel-environment"
        role="tabpanel"
        aria-labelledby="tab-environment"
        className={workspaceTab === 'environment' ? 'env-panel' : 'env-panel is-hidden'}
      >
        {activeEnvironment ? (
          <>
            <DraftActions
              dirty={envDirty}
              saving={savingEnv}
              error={envSaveError}
              onSave={() => void saveEnvironment()}
              onCancel={() => {
                setEnvDraft(null)
                setEnvSaveError(null)
              }}
            />
            <div className="env-panel-body">
              <h2>{activeEnvironment.name}</h2>
              <EnvironmentEditor
                environmentId={activeEnvironment.id}
                variables={editorVars}
                secretKeys={secretKeys}
                collectionVars={requestCollectionVars}
                disabled={savingEnv}
                onChange={onEnvChange}
                onAdd={onEnvAdd}
              />
            </div>
          </>
        ) : (
          <p className="muted env-empty">No environment loaded.</p>
        )}
      </div>

      <div
        id="panel-authorize"
        role="tabpanel"
        aria-labelledby="tab-authorize"
        className={workspaceTab === 'authorize' ? 'authorize-panel' : 'authorize-panel is-hidden'}
      >
        {creatingAuthorization || activeAuthorization || visibleAuthorizations.length > 0 ? (
          <>
            <DraftActions
              dirty={authDirty}
              saving={savingAuth}
              error={authSaveError}
              onSave={() => void saveAuthorization()}
              onCancel={() => {
                setAuthDraft(null)
                setAuthSaveError(null)
                if (creatingAuthorization) setCreatingAuthorization(false)
              }}
            />
            <div className="env-panel-body">
              <div className="auth-switcher">
                <label>
                  Configuration
                  <select
                    value={authSelectValue}
                    disabled={savingAuth}
                    onChange={(event) => requestAuthorization(event.target.value)}
                  >
                    {creatingAuthorization ? <option value="">New configuration</option> : null}
                    {!creatingAuthorization && authorizationSelectOptions.length === 0 ? (
                      <option value="">No configurations</option>
                    ) : null}
                    {authorizationSelectOptions.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="secondary"
                  disabled={savingAuth || !sourceLayout || creatingAuthorization}
                  onClick={requestNewAuthorization}
                >
                  New
                </button>
              </div>
              {activeGroup?.authorizations?.length &&
              visibleAuthorizations.length === 0 &&
              !creatingAuthorization ? (
                <p className="error">
                  No authorize configurations matched for {activeGroup.name}. This suite lists{' '}
                  {activeGroup.authorizations.join(', ')} but loaded{' '}
                  {authorizations.length === 0
                    ? 'none'
                    : authorizations.map((entry) => entry.name).join(', ')}
                  . Reload the suite or fix names in suite.groups.yaml and authorizations/.
                </p>
              ) : null}
              {collectionOAuthFields &&
              activeAuthorization &&
              !creatingAuthorization &&
              !authorizationFieldsEqual(authBaseline, {
                ...collectionOAuthFields,
                name: authBaseline.name,
                clientSecret: authBaseline.clientSecret,
              }) ? (
                <p className="muted auth-collection-hint">
                  The active collection&apos;s OAuth settings differ from this configuration.{' '}
                  <button
                    type="button"
                    className="link-button"
                    disabled={savingAuth}
                    onClick={applyCollectionOAuthToDraft}
                  >
                    Apply collection OAuth
                  </button>{' '}
                  then save.
                </p>
              ) : null}
              <AuthorizeConfigForm
                fields={authEditorFields}
                env={savedEnvVars}
                collectionVars={requestCollectionVars}
                disabled={savingAuth}
                nameError={authNameConflict}
                onOpenExisting={
                  creatingAuthorization && authNameConflict
                    ? () => openExistingAuthorizationForName(authEditorFields.name)
                    : undefined
                }
                onChange={onAuthorizationChange}
              />
            </div>
          </>
        ) : (
          <div className="env-panel-body">
            <div className="auth-switcher">
              <button
                type="button"
                className="secondary"
                disabled={!sourceLayout}
                onClick={requestNewAuthorization}
              >
                New
              </button>
            </div>
            <p className="muted">
              {sourceLayout
                ? 'No authorization configuration yet. Create one, paste the client values, and save.'
                : 'Authorization configurations are saved in the suite source directory.'}
            </p>
          </div>
        )}
      </div>

      <div
        id="panel-last-sent"
        role="tabpanel"
        aria-labelledby="tab-last-sent"
        className={workspaceTab === 'last-sent' ? 'last-sent' : 'last-sent is-hidden'}
      >
        <LastSentPanel record={lastSent} />
      </div>

      <div
        id="panel-devtools"
        role="tabpanel"
        aria-labelledby="tab-devtools"
        className={workspaceTab === 'devtools' ? 'dev-tools' : 'dev-tools is-hidden'}
      >
        <DevTools />
      </div>

      <div
        id="panel-test-users"
        role="tabpanel"
        aria-labelledby="tab-test-users"
        className={workspaceTab === 'test-users' ? 'test-users' : 'test-users is-hidden'}
      >
        <TestUsers
          folders={visibleTestUserFolders}
          onCreate={async (input) => {
            const next = await createTestUser(input)
            applySuiteState(next)
          }}
          onUpdateNotes={async (sourceFile, notes) => {
            const next = await updateTestUserNotes(sourceFile, notes)
            applySuiteState(next)
          }}
        />
      </div>

      <AuthorizePanel
        open={showAuthorize}
        hasConfig={hasAuthorization}
        configName={savedAuthorization?.name ?? null}
        grantType={authorizePanelGrantType}
        getTokenLabel={null}
        tokenPreview={authorizeTokenPreview}
        tokenHint={authorizeTokenHint}
        authorizing={authorizing}
        error={sendError}
        onClose={() => setShowAuthorize(false)}
        onGetToken={() => void onAuthorize()}
        onClearCookies={async () => {
          const res = await fetch('/api/oauth/clear-session', { method: 'POST' })
          const payload = (await res.json()) as { error?: string }
          if (!res.ok) {
            throw new Error(payload.error || 'Could not clear cookies.')
          }
        }}
        onClearToken={() => {
          if (!savedAuthorization) return
          setSendError(null)
          const targets = authorizationTokenTargets(
            savedAuthorization.grant,
            savedAuthorization.tokenEnvKey,
          )
          const patches = authorizationTokenClearPatches(targets)
          if (Object.keys(patches).length > 0) {
            applyAuthorizedEnvPatches(patches)
          }
          if (targets.usesCollectionToken) {
            updateCollectionToken(undefined)
          }
        }}
        onPasteToken={(t) => {
          if (!savedAuthorization) return
          const token = stripBearerPrefix(t)
          if (!token) return
          const targets = authorizationTokenTargets(
            savedAuthorization.grant,
            savedAuthorization.tokenEnvKey,
          )
          const envKey = targets.envKeys[0]
          if (envKey) {
            applyAuthorizedEnvToken(envKey, token)
          } else if (targets.usesCollectionToken) {
            updateCollectionToken(token)
          }
          if (targets.mirrorEnvKey) {
            applyAuthorizedEnvToken(targets.mirrorEnvKey, token)
          }
        }}
      />

      <UnsavedChangesModal
        open={pendingLeave?.type === 'authorization' && (creatingAuthorization || activeAuthorization !== null)}
        title="Unsaved authorization changes"
        message={
          creatingAuthorization
            ? 'Save this new authorization before leaving?'
            : activeAuthorization
              ? `Save changes to ${activeAuthorization.name} before leaving?`
              : ''
        }
        saving={savingAuth}
        error={authSaveError}
        onSave={() => {
          void (async () => {
            if (pendingLeave?.type !== 'authorization') return
            const leave = pendingLeave.action
            const saved = await saveAuthorization()
            if (!saved) return
            applyAuthorizationLeave(leave)
            setPendingLeave(null)
          })()
        }}
        onDiscard={() => {
          if (pendingLeave?.type !== 'authorization') return
          const leave = pendingLeave.action
          applyAuthorizationLeave(leave)
          setPendingLeave(null)
        }}
        onCancel={() => {
          if (!savingAuth) setPendingLeave(null)
        }}
      />

      <UnsavedChangesModal
        open={pendingLeave?.type === 'environment' && activeEnvironment !== undefined}
        title="Unsaved environment changes"
        message={
          activeEnvironment
            ? `Save changes to ${activeEnvironment.name} before leaving?`
            : ''
        }
        saving={savingEnv}
        error={envSaveError}
        onSave={() => {
          void (async () => {
            if (pendingLeave?.type !== 'environment') return
            const leave = pendingLeave.action
            const saved = await saveEnvironment()
            if (!saved) return
            applyEnvironmentLeave(leave)
            setPendingLeave(null)
          })()
        }}
        onDiscard={() => {
          if (pendingLeave?.type !== 'environment') return
          const leave = pendingLeave.action
          setEnvDraft(null)
          setEnvSaveError(null)
          applyEnvironmentLeave(leave)
          setPendingLeave(null)
        }}
        onCancel={() => {
          if (!savingEnv) setPendingLeave(null)
        }}
      />

      <UnsavedChangesModal
        open={pendingLeave?.type === 'request' && selectedLeaf !== null}
        title="Unsaved request changes"
        message={
          selectedLeaf ? `Save changes to ${selectedLeaf.name} before leaving?` : ''
        }
        saving={savingRequest}
        error={requestSaveError}
        onSave={() => {
          void (async () => {
            if (pendingLeave?.type !== 'request') return
            const leave = pendingLeave.action
            const saved = await saveRequest()
            if (!saved) return
            applyRequestLeave(leave)
            setPendingLeave(null)
          })()
        }}
        onDiscard={() => {
          if (pendingLeave?.type !== 'request') return
          const leave = pendingLeave.action
          clearRequestDraft()
          applyRequestLeave(leave)
          setPendingLeave(null)
        }}
        onCancel={() => {
          if (!savingRequest) setPendingLeave(null)
        }}
      />

      <SuiteSettings
        open={showSuiteSettings}
        suitePath={suitePath}
        suiteError={suiteError}
        saving={savingPath}
        onClose={() => setShowSuiteSettings(false)}
        onSave={async (path) => {
          await saveSuitePath(path)
          setShowSuiteSettings(false)
        }}
        onClear={async () => {
          await saveSuitePath(null)
        }}
      />
    </div>
  )
}