import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'
import { AuthorizePanel } from './components/AuthorizePanel'
import { CollectionTree } from './components/CollectionTree'
import { DevTools } from './components/DevTools'
import { DraftActions } from './components/DraftActions'
import { EnvironmentEditor } from './components/EnvironmentEditor'
import { RequestPanel } from './components/RequestPanel'
import { UnsavedChangesModal } from './components/UnsavedChangesModal'
import { ResponsePanel } from './components/ResponsePanel'
import { SuiteSettings } from './components/SuiteSettings'
import { TestUsers } from './components/TestUsers'
import {
  buildOutgoingRequest,
  collectionIdFromFile,
  environmentIdFromFile,
  flattenRequests,
  parseEnvironmentFile,
  replaceItemAtPath,
} from './lib/collection'
import { parseHeaderText } from './lib/requestEdit'
import {
  applyRequestFieldsToItem,
  isRequestDraftDirty,
  requestFieldsEqual,
  savedRequestFields,
  type RequestDraftFields,
} from './lib/requestDraft'
import { collectionVariablesToMap } from './lib/variables'
import {
  buildClientCredentialsTokenRequest,
  extractAccessToken,
  oauthGrantType,
  readAuthorizationCodeSettings,
} from './lib/oauth'
import { sendThroughProxy } from './lib/proxyClient'
import { collectTestScripts, runTestScripts } from './lib/scripts'
import {
  loadActiveCollectionId,
  loadActiveEnvironmentId,
  loadCollectionTokens,
  loadCollections,
  loadEnvMtimes,
  loadEnvOverrides,
  loadEnvironments,
  saveActiveCollectionId,
  saveActiveEnvironmentId,
  saveCollectionTokens,
  saveCollections,
  saveEnvMtimes,
  saveEnvOverrides,
  saveEnvironments,
} from './lib/storage'
import { isEnvironmentDraftDirty } from './lib/environmentDraft'
import {
  createTestUser,
  persistEnvironmentToDisk,
  persistRequestToDisk,
  updateTestUserNotes,
} from './lib/suiteClient'
import { useSuiteSync } from './lib/useSuiteSync'
import type {
  OutgoingRequest,
  PostmanCollectionFile,
  PostmanEnvironmentFile,
  ProxyResponse,
  ScriptRunResult,
  StoredCollection,
  StoredEnvironment,
} from './lib/types'

const SECRET_KEY_RE = /(secret|token|password|client-secret)/i

type WorkspaceTab = 'requests' | 'environment' | 'devtools' | 'test-users'

type PendingEnvironmentLeave =
  | { kind: 'tab'; tab: WorkspaceTab }
  | { kind: 'environment'; id: string }

type PendingRequestLeave =
  | { kind: 'tab'; tab: WorkspaceTab }
  | { kind: 'request'; id: string }
  | { kind: 'collection'; id: string }

type PendingLeave =
  | { type: 'environment'; action: PendingEnvironmentLeave }
  | { type: 'request'; action: PendingRequestLeave }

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

  const collections = useMemo((): StoredCollection[] => {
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

  const environments = useMemo((): StoredEnvironment[] => {
    if (suitePath && suiteState) {
      return suiteState.environments.map((e) => ({
        id: e.id,
        name: e.name,
        variables: sourceLayout
          ? e.variables
          : { ...e.variables, ...(envOverrides[e.id] ?? {}) },
      }))
    }
    return importedEnvironments.map((e) => ({
      ...e,
      variables: { ...e.variables, ...(envOverrides[e.id] ?? {}) },
    }))
  }, [suitePath, suiteState, sourceLayout, envOverrides, importedEnvironments])

  const activeEnvironmentSourceFile = useMemo(() => {
    if (!activeEnvironmentId || !suiteState) return null
    return suiteState.environments.find((e) => e.id === activeEnvironmentId)?.sourceFile ?? null
  }, [activeEnvironmentId, suiteState])

  const persistEnvironmentDisk = useCallback(
    async (variables: Record<string, string>) => {
      if (!sourceLayout || !activeEnvironmentSourceFile) return
      try {
        await persistEnvironmentToDisk(activeEnvironmentSourceFile, variables)
      } catch (e) {
        setSendError(e instanceof Error ? e.message : String(e))
      }
    },
    [activeEnvironmentSourceFile, sourceLayout],
  )

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === activeCollectionId) ?? collections[0],
    [collections, activeCollectionId],
  )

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
      if (SECRET_KEY_RE.test(k)) keys.add(k)
    }
    return keys
  }, [editorVars])

  const hasOAuth2 = activeCollection?.raw.auth?.type === 'oauth2'

  useEffect(() => {
    if (activeCollection && !activeCollectionId) {
      setActiveCollectionId(activeCollection.id)
    }
  }, [activeCollection, activeCollectionId])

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
  }

  const onEnvChange = (key: string, value: string) => {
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
    setEnvDraft(null)
    setEnvSaveError(null)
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

  const requestWorkspaceTab = (tab: WorkspaceTab) => {
    if (savingEnv || savingRequest || tab === workspaceTab) return
    if (envDirty && workspaceTab === 'environment') {
      setPendingLeave({ type: 'environment', action: { kind: 'tab', tab } })
      return
    }
    if (requestDirty && workspaceTab === 'requests') {
      setPendingLeave({ type: 'request', action: { kind: 'tab', tab } })
      return
    }
    if (workspaceTab === 'environment') {
      setEnvDraft(null)
      setEnvSaveError(null)
    }
    if (workspaceTab === 'requests') {
      clearRequestDraft()
    }
    setWorkspaceTab(tab)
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

  const authorizeGrant = useMemo(() => {
    if (!activeCollection) return null
    return oauthGrantType(
      activeCollection.raw,
      savedEnvVars,
      collectionVariablesToMap(activeCollection.raw.variable),
    )
  }, [activeCollection, savedEnvVars])

  const onAuthorize = async () => {
    if (!activeCollection) return
    const collectionVars = collectionVariablesToMap(activeCollection.raw.variable)
    if (authorizeGrant === 'authorization_code') {
      const settings = readAuthorizationCodeSettings(
        activeCollection.raw,
        savedEnvVars,
        collectionVars,
      )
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
        updateCollectionToken(payload.accessToken)
      } catch (e) {
        setSendError(e instanceof Error ? e.message : String(e))
      } finally {
        setAuthorizing(false)
      }
      return
    }
    const spec = buildClientCredentialsTokenRequest(
      activeCollection.raw,
      savedEnvVars,
      collectionVars,
    )
    if (!spec) {
      setSendError('Could not build client credentials token request.')
      return
    }
    setAuthorizing(true)
    setSendError(null)
    try {
      const tokenRes = await sendThroughProxy(spec.tokenRequest)
      const token = extractAccessToken(tokenRes.body)
      if (!token) {
        throw new Error(`Token response did not include access_token: ${tokenRes.body}`)
      }
      updateCollectionToken(token)
      if (sourceLayout && Object.prototype.hasOwnProperty.call(savedEnvVars, 'access-token')) {
        void persistEnvironmentDisk({ ...savedEnvVars, 'access-token': token })
        setEnvDraft((current) => {
          if (!activeEnvironment || current?.environmentId !== activeEnvironment.id) return current
          return {
            ...current,
            variables: { ...current.variables, 'access-token': token },
          }
        })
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
        e.id === activeEnvironment.id ? { ...e, variables: patched } : e,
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

  const onSend = async (request: OutgoingRequest) => {
    if (!activeCollection || !selectedLeaf || !requestPreview) return
    setSending(true)
    setSendError(null)
    setResponse(null)
    setScriptResult(null)
    try {
      const proxyRes = await sendThroughProxy(request)
      setResponse(proxyRes)

      const testLines = collectTestScripts(
        selectedLeaf.item.event,
        activeCollection.raw.event,
      )
      const result = runTestScripts(testLines, proxyRes, { ...savedEnvVars })
      setScriptResult(result)
      patchEnvironmentFromScript(result.envPatches)
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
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
          <label>
            Collection
            <select
              value={activeCollection?.id ?? ''}
              onChange={(e) => requestCollection(e.target.value)}
            >
              {collections.length === 0 ? (
                <option value="">{emptyMessage}</option>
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
                <option value="">No environments loaded</option>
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
              onChange={onRequestFieldsChange}
              onHeaderError={setRequestHeaderError}
              onSend={(request) => void onSend(request)}
            />
            <ResponsePanel
              response={response}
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
                variables={editorVars}
                secretKeys={secretKeys}
                disabled={savingEnv}
                onChange={onEnvChange}
              />
            </div>
          </>
        ) : (
          <p className="muted env-empty">No environment loaded.</p>
        )}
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
          folders={suiteState?.testUsers ?? []}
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
        hasOAuth2={Boolean(hasOAuth2)}
        grantType={authorizeGrant}
        tokenPreview={activeCollection?.accessToken ?? collectionTokens[activeCollection?.id ?? ''] ?? null}
        authorizing={authorizing}
        onClose={() => setShowAuthorize(false)}
        onGetToken={() => void onAuthorize()}
        onClearCookies={async () => {
          const res = await fetch('/api/oauth/clear-session', { method: 'POST' })
          const payload = (await res.json()) as { error?: string }
          if (!res.ok) {
            throw new Error(payload.error || 'Could not clear cookies.')
          }
        }}
        onClearToken={() => updateCollectionToken(undefined)}
        onPasteToken={(t) => updateCollectionToken(t)}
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