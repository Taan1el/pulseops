import { useCallback, useEffect, useRef, useState } from 'react'
import { EditError } from './ops'
import { requestPersistence, type Persistence } from './persistence'
import { describeSaveFailure } from './storageErrors'
import { emptyWorkspace, validateWorkspace, type Workspace } from './status'
import {
  WorkspaceConflictError,
  clearWorkspace,
  loadWorkspaceSnapshot,
  saveWorkspace,
  subscribeToChanges,
} from './workspace'

const errorText = (error: unknown): string => (error instanceof Error && error.message ? error.message : 'Browser storage failed.')

export interface WorkspaceStore {
  workspace: Workspace | null
  loading: boolean
  /** Why the saved workspace could not be read. Empty when it loaded. */
  loadError: string
  busy: boolean
  /** Another tab saved a newer version since this one loaded. */
  stale: boolean
  /** When the last change in this tab was saved. */
  savedAt: Date | null
  /** Whether the browser agreed to keep the workspace, asked once after the first save. */
  persistence: Persistence
  /** Changes saved since the last status.json export or import. */
  unbackedChanges: number
  reload: () => Promise<void>
  /** Applies an edit and saves it. Resolves to an error message, or null on success. */
  apply: (edit: (current: Workspace) => Workspace) => Promise<string | null>
  /** Replaces the whole workspace with an imported one. */
  replace: (next: Workspace) => Promise<string | null>
  clear: () => Promise<string | null>
  markBackedUp: () => void
}

/** Loads the saved workspace and saves each edit with a revision check, so a stale tab cannot overwrite newer work. */
export function useWorkspaceStore(): WorkspaceStore {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [unbackedChanges, setUnbackedChanges] = useState(0)
  const [persistence, setPersistence] = useState<Persistence>('unknown')
  const persistenceAsked = useRef(false)
  const revision = useRef(0)
  const current = useRef<Workspace | null>(null)
  const loadId = useRef(0)
  const saving = useRef(false)

  const reload = useCallback(async () => {
    const request = ++loadId.current
    setLoading(true)
    setLoadError('')
    try {
      const snapshot = await loadWorkspaceSnapshot<unknown>()
      if (request !== loadId.current) return
      const next = snapshot.data === null ? emptyWorkspace() : validateWorkspace(snapshot.data)
      revision.current = snapshot.revision
      current.current = next
      setWorkspace(next)
      setStale(false)
    } catch (cause) {
      if (request !== loadId.current) return
      current.current = null
      setWorkspace(null)
      setLoadError(errorText(cause))
    } finally {
      if (request === loadId.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
    const stop = subscribeToChanges(() => setStale(true))
    return () => {
      loadId.current += 1
      stop()
    }
  }, [reload])

  const save = useCallback(async (next: () => Workspace, backedUp: boolean): Promise<string | null> => {
    if (!current.current) return 'The saved workspace is not loaded. Reload it first.'
    if (saving.current) return 'The previous change is still saving. Try again in a moment.'
    saving.current = true
    setBusy(true)
    try {
      const value = next()
      revision.current = await saveWorkspace(value, { expectedRevision: revision.current })
      current.current = value
      setWorkspace(value)
      setSavedAt(new Date())
      if (!persistenceAsked.current) {
        persistenceAsked.current = true
        void requestPersistence().then(setPersistence)
      }
      setUnbackedChanges((count) => (backedUp ? 0 : count + 1))
      return null
    } catch (cause) {
      if (cause instanceof EditError) return cause.message
      if (cause instanceof WorkspaceConflictError) {
        setStale(true)
        return 'Another tab saved a newer version. Reload the saved workspace, then repeat this change.'
      }
      return describeSaveFailure(cause)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }, [])

  const apply = useCallback((edit: (value: Workspace) => Workspace) => save(() => edit(current.current as Workspace), false), [save])
  const replace = useCallback((next: Workspace) => save(() => next, true), [save])

  const clear = useCallback(async (): Promise<string | null> => {
    if (saving.current) return 'The previous change is still saving. Try again in a moment.'
    saving.current = true
    setBusy(true)
    try {
      await clearWorkspace()
      saving.current = false
      await reload()
      setSavedAt(null)
      setUnbackedChanges(0)
      return null
    } catch (cause) {
      return describeSaveFailure(cause, 'The workspace was not cleared.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }, [reload])

  const markBackedUp = useCallback(() => setUnbackedChanges(0), [])

  return { workspace, loading, loadError, busy, stale, savedAt, persistence, unbackedChanges, reload, apply, replace, clear, markBackedUp }
}
