import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSuiteState, setSuitePath, type SuiteStatePayload } from './suiteClient'

const POLL_MS = 1500

export function useSuiteSync() {
  const [suiteState, setSuiteState] = useState<SuiteStatePayload | null>(null)
  const [suiteError, setSuiteError] = useState<string | null>(null)
  const [savingPath, setSavingPath] = useState(false)
  const revisionRef = useRef<number | null>(null)

  const applyState = useCallback((next: SuiteStatePayload) => {
    setSuiteState(next)
    setSuiteError(next.error)
    revisionRef.current = next.revision
  }, [])

  const applyIncoming = useCallback(
    (next: SuiteStatePayload) => {
      if (revisionRef.current !== null && next.revision <= revisionRef.current) return
      applyState(next)
    },
    [applyState],
  )

  const load = useCallback(async () => {
    try {
      const next = await fetchSuiteState()
      applyIncoming(next)
    } catch (e) {
      setSuiteError(e instanceof Error ? e.message : String(e))
    }
  }, [applyIncoming])

  useEffect(() => {
    void load()
    const id = window.setInterval(() => {
      void (async () => {
        try {
          const next = await fetchSuiteState()
          applyIncoming(next)
        } catch {
          // keep last good state while dev server restarts
        }
      })()
    }, POLL_MS)
    return () => window.clearInterval(id)
  }, [applyIncoming, load])

  const saveSuitePath = useCallback(
    async (suitePath: string | null) => {
      setSavingPath(true)
      setSuiteError(null)
      try {
        const next = await setSuitePath(suitePath)
        applyIncoming(next)
      } catch (e) {
        setSuiteError(e instanceof Error ? e.message : String(e))
        throw e
      } finally {
        setSavingPath(false)
      }
    },
    [applyIncoming],
  )

  return {
    suiteState,
    suiteError,
    savingPath,
    saveSuitePath,
    reloadSuite: load,
    applySuiteState: applyIncoming,
  }
}