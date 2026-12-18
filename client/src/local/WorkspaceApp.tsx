import { useEffect, useState } from 'react'
import App from '../App'
import { LocalStatus } from './LocalStatus'
import { UpdateNotice } from './UpdateNotice'
import { describeSaveFailure } from './storageErrors'
import { loadMode, saveMode, type WorkspaceMode } from './workspace'
import './workspace.css'

type InstallPrompt = Event & { prompt(): Promise<void> }

const IS_LOCAL_BUILD = import.meta.env.VITE_DEMO_MODE === 'true'

/**
 * The published build lets you choose between the sample dashboard and your own
 * workspace. Every other build (development, the server build) is the plain dashboard.
 */
export function WorkspaceApp() {
  const [mode, setMode] = useState<WorkspaceMode>('sample')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [install, setInstall] = useState<InstallPrompt | null>(null)

  useEffect(() => {
    if (!IS_LOCAL_BUILD) return
    let active = true
    loadMode()
      .then((value) => { if (active) setMode(value) })
      .catch(() => { if (active) setError('Browser storage could not be read. Your workspace may not be available.') })
      .finally(() => { if (active) setReady(true) })
    const offered = (event: Event) => {
      event.preventDefault()
      setInstall(event as InstallPrompt)
    }
    window.addEventListener('beforeinstallprompt', offered)
    return () => {
      active = false
      window.removeEventListener('beforeinstallprompt', offered)
    }
  }, [])

  if (!IS_LOCAL_BUILD) return <App />

  const choose = (next: WorkspaceMode) => {
    saveMode(next)
      .then(() => { setMode(next); setError('') })
      .catch((cause: unknown) => setError(describeSaveFailure(cause, 'The data source choice was not saved.')))
  }

  return (
    <>
      <UpdateNotice />
      <section aria-label="Data source" className="workspace-source">
        <div>
          <label htmlFor="data-source">Data source</label>
          <select disabled={!ready} id="data-source" onChange={(event) => choose(event.target.value as WorkspaceMode)} value={mode}>
            <option value="sample">Sample data</option>
            <option value="workspace">Your workspace</option>
          </select>
        </div>
        <p>Your data stays in this browser. PulseOps builds a status page from what you enter and does not monitor anything.</p>
        {install && <button onClick={() => void install.prompt().then(() => setInstall(null))} type="button">Install PulseOps</button>}
        {error && <p role="alert">{error}</p>}
      </section>
      {ready && (mode === 'workspace' ? <LocalStatus /> : <App />)}
    </>
  )
}
