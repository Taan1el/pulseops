import { useEffect, useRef, useState } from 'react'
import { downloadFile } from './files'
import { importStatus } from './importStatus'
import { emptyWorkspace, overallStatus, parseWorkspace, statusHtml, type LocalIncident, type LocalIncidentSeverity, type LocalIncidentStatus, type LocalService, type LocalServiceStatus, type Workspace } from './status'
import { loadWorkspaceSnapshot, saveWorkspace } from './workspace'
import './local.css'

const serviceStatuses: LocalServiceStatus[] = ['operational', 'degraded', 'outage', 'maintenance']
const incidentStatuses: LocalIncidentStatus[] = ['investigating', 'identified', 'monitoring', 'resolved']
const severities: LocalIncidentSeverity[] = ['p1', 'p2', 'p3', 'p4']
const label = (value: string) => value[0].toUpperCase() + value.slice(1)
const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`
const when = (value: string) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Browser storage failed. Try again.'

export function LocalStatus() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [changed, setChanged] = useState(false)
  const [title, setTitle] = useState('')
  const [serviceId, setServiceId] = useState<string | null>(null)
  const [serviceName, setServiceName] = useState('')
  const [serviceDescription, setServiceDescription] = useState('')
  const [serviceStatus, setServiceStatus] = useState<LocalServiceStatus>('operational')
  const [incidentId, setIncidentId] = useState<string | null>(null)
  const [incidentServiceId, setIncidentServiceId] = useState('')
  const [incidentTitle, setIncidentTitle] = useState('')
  const [incidentSummary, setIncidentSummary] = useState('')
  const [incidentSeverity, setIncidentSeverity] = useState<LocalIncidentSeverity>('p3')
  const [incidentStatus, setIncidentStatus] = useState<LocalIncidentStatus>('investigating')
  const [updateId, setUpdateId] = useState<string | null>(null)
  const [updateStatus, setUpdateStatus] = useState<LocalIncidentStatus>('investigating')
  const [updateMessage, setUpdateMessage] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState('')
  const [incoming, setIncoming] = useState<Workspace | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const writeLock = useRef(false)
  const revisionRef = useRef(0)
  const dialogRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const wasImportOpen = useRef(false)
  useEffect(() => {
    if (importOpen) wasImportOpen.current = true
    else if (wasImportOpen.current && !busy && !importBusy) {
      wasImportOpen.current = false
      openerRef.current?.focus()
    }
  }, [importOpen, busy, importBusy])

  const loadId = useRef(0)
  const mounted = useRef(true)

  async function reload() {
    if (writeLock.current) return
    const request = ++loadId.current
    setLoading(true)
    setError('')
    try {
      const snapshot = await loadWorkspaceSnapshot<Workspace>()
      if (!mounted.current || request !== loadId.current) return
      const next = snapshot.data === null ? emptyWorkspace() : parseWorkspace(JSON.stringify(snapshot.data))
      revisionRef.current = snapshot.revision
      setWorkspace(next)
      setTitle(next.title)
      setNotice(snapshot.data ? 'Saved in this browser.' : 'New workspace. Changes are saved in this browser.')
      setServiceId(null)
      setIncidentId(null)
      setUpdateId(null)
    } catch (cause) {
      if (!mounted.current || request !== loadId.current) return
      setError(`Could not load saved workspace: ${errorText(cause)}`)
    } finally { if (mounted.current && request === loadId.current) setLoading(false) }
  }

  useEffect(() => { mounted.current = true; void reload(); return () => { mounted.current = false; loadId.current += 1 } }, [])

  async function commit(next: Workspace, message = 'Saved in this browser.'): Promise<boolean> {
    if (writeLock.current) return false
    writeLock.current = true
    setBusy(true)
    setError('')
    try {
      const checked = parseWorkspace(JSON.stringify(next))
      const nextRevision = await saveWorkspace(checked, { expectedRevision: revisionRef.current })
      if (!mounted.current) return false
      revisionRef.current = nextRevision
      setWorkspace(checked)
      setTitle(checked.title)
      setNotice(message)
      setChanged(true)
      return true
    } catch (cause) {
      const message = errorText(cause)
      if (importOpen) setImportError(message)
      setError(message.includes('another tab') ? `${message} Choose Reload saved to use the latest workspace.` : `Changes were not saved: ${message}`)
      return false
    } finally { writeLock.current = false; setBusy(false) }
  }

  function editService(service?: LocalService) {
    setServiceId(service?.id ?? '')
    setServiceName(service?.name ?? '')
    setServiceDescription(service?.description ?? '')
    setServiceStatus(service?.status ?? 'operational')
  }

  function editIncident(incident?: LocalIncident) {
    setIncidentId(incident?.id ?? '')
    setIncidentServiceId(incident?.serviceId ?? workspace?.services[0]?.id ?? '')
    setIncidentTitle(incident?.title ?? '')
    setIncidentSummary(incident?.summary ?? '')
    setIncidentSeverity(incident?.severity ?? 'p3')
    setIncidentStatus(incident?.status ?? 'investigating')
  }

  function closeImport() {
    if (importBusy || busy) return
    setImportOpen(false)
    setIncoming(null)
    setImportError('')
    openerRef.current?.focus()
  }

  useEffect(() => {
    if (!importOpen) return
    if (!importBusy && !busy) {
      if (incoming) document.getElementById('local-replace')?.focus()
      else fileRef.current?.focus()
    } else dialogRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); if (!importBusy && !busy) closeImport() }
      if (event.key !== 'Tab') return
      const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])
      if (!controls.length) { event.preventDefault(); dialogRef.current?.focus(); return }
      const first = controls[0], last = controls[controls.length - 1]
      if (document.activeElement === dialogRef.current || !dialogRef.current?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); return }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [importOpen, importBusy, busy, incoming])

  if (loading) return <main className="local-page"><p role="status">Loading your workspace...</p></main>
  if (!workspace) return <main className="local-page"><p role="alert">{error}</p><button className="local-button" onClick={() => void reload()} type="button">Retry load</button></main>

  const sortedIncidents = [...workspace.incidents].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const activeCount = workspace.incidents.filter(item => item.status !== 'resolved').length
  const disabled = busy || importBusy

  return <div className="local-page">
    <header className="local-head">
      <div className="local-headline"><p className="local-wordmark">PulseOps</p><p className="local-kicker">Static status editor</p></div>
      <h1 className="local-overall">{overallStatus(workspace)}</h1>
      <p>This is a status page editor. It does not monitor services or update exported pages.</p>
      <form className="local-title-form" onSubmit={event => { event.preventDefault(); void commit({ ...workspace, title: title.trim() }).then(ok => { if (!ok) setTitle(workspace.title) }) }}>
        <label htmlFor="local-workspace-title">Status page title</label>
        <div className="local-form-line"><input id="local-workspace-title" maxLength={200} onChange={event => setTitle(event.target.value)} required value={title} disabled={disabled}/><button className="local-button local-button-primary" disabled={disabled || title.trim() === workspace.title} type="submit">Save title</button></div>
      </form>
      <div className="local-status-line"><output aria-live="polite">{busy ? 'Saving...' : error ? 'Last change was not saved.' : notice}</output>{changed && <button className="local-link" onClick={() => { setExportOpen(true); setChanged(false) }} type="button">Export a backup</button>}</div>
      {error && <div className="local-alert" role="alert"><span>{error}</span><button className="local-button" disabled={disabled} onClick={() => void reload()} type="button">Reload saved</button></div>}
      <div className="local-actions"><button className="local-button" disabled={disabled} onClick={event => { openerRef.current = event.currentTarget; setImportOpen(true); setIncoming(null); setImportError(''); setError('') }} type="button">Import status JSON</button><div className="local-export"><button aria-expanded={exportOpen} className="local-button" disabled={disabled} onClick={() => setExportOpen(value => !value)} type="button">Export status</button>{exportOpen && <div className="local-export-menu"><button className="local-button" onClick={() => { downloadFile('status.json', JSON.stringify(workspace, null, 2), 'application/json'); setExportOpen(false) }} type="button">Download status.json</button><button className="local-button" onClick={() => { downloadFile('status.html', statusHtml(workspace), 'text/html'); setExportOpen(false) }} type="button">Download status.html</button></div>}</div></div>
      <p className="local-meta">{count(workspace.services.length, 'service')} · {count(activeCount, 'active incident')} · Saved locally</p>
    </header>

    <main className="local-columns">
      <section aria-labelledby="local-services-heading" className="local-rail">
        <div className="local-section-head"><div><h2 id="local-services-heading">Services</h2><p>{count(workspace.services.length, 'service')}</p></div><button className="local-button" disabled={disabled || serviceId !== null} onClick={() => editService()} type="button">Add service</button></div>
        {serviceId !== null && <form aria-label={serviceId ? 'Edit service' : 'New service'} className="local-edit-form" onSubmit={event => { event.preventDefault(); const item: LocalService = { id: serviceId || crypto.randomUUID(), name: serviceName.trim(), description: serviceDescription.trim(), status: serviceStatus }; const services = serviceId ? workspace.services.map(old => old.id === serviceId ? item : old) : [...workspace.services, item]; void commit({ ...workspace, services }).then(ok => { if (ok) setServiceId(null) }) }}>
          <h3>{serviceId ? 'Edit service' : 'New service'}</h3><label>Name<input maxLength={100} required value={serviceName} onChange={event => setServiceName(event.target.value)} disabled={disabled}/></label><label>Description<textarea required maxLength={1000} value={serviceDescription} onChange={event => setServiceDescription(event.target.value)} disabled={disabled}/></label><label>Status<select aria-label="Status" value={serviceStatus} onChange={event => setServiceStatus(event.target.value as LocalServiceStatus)} disabled={disabled}>{serviceStatuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><div className="local-form-actions"><button className="local-button local-button-primary" disabled={disabled} type="submit">Save service</button><button className="local-button" disabled={disabled} onClick={() => setServiceId(null)} type="button">Cancel</button></div>
        </form>}
        {workspace.services.length === 0 ? <p className="local-empty">No services yet. Add one before declaring an incident.</p> : <ul className="local-service-list">{workspace.services.map(service => <li key={service.id}><div className="local-service-title"><strong>{service.name}</strong><span className={`local-status local-status-${service.status}`}>{label(service.status)}</span></div><p>{service.description}</p><div className="local-row-actions"><button className="local-link" disabled={disabled} onClick={() => editService(service)} type="button">Edit {service.name}</button><button className="local-link local-danger" disabled={disabled} onClick={() => { const references = workspace.incidents.filter(item => item.serviceId === service.id).length; if (references) { setError(`${service.name} has ${count(references, 'incident')}. Delete those incidents first.`); return } if (window.confirm(`Delete service ${service.name}?`)) void commit({ ...workspace, services: workspace.services.filter(item => item.id !== service.id) }) }} type="button">Delete {service.name}</button></div></li>)}</ul>}
      </section>
      <section aria-labelledby="local-incidents-heading" className="local-timeline-region">
        <div className="local-section-head"><div><h2 id="local-incidents-heading">Incident timeline</h2><p>{count(workspace.incidents.length, 'incident')}, newest first</p></div><button className="local-button local-button-primary" disabled={disabled || incidentId !== null || workspace.services.length === 0} onClick={() => editIncident()} type="button">Declare incident</button></div>
        {incidentId !== null && <form aria-label={incidentId ? 'Edit incident' : 'New incident'} className="local-edit-form" onSubmit={event => { event.preventDefault(); const now = new Date().toISOString(); const previous = workspace.incidents.find(item => item.id === incidentId); const item: LocalIncident = { id: previous?.id ?? crypto.randomUUID(), serviceId: incidentServiceId, title: incidentTitle.trim(), summary: incidentSummary.trim(), severity: incidentSeverity, status: incidentStatus, createdAt: previous?.createdAt ?? now, updatedAt: now, updates: previous?.updates ?? [] }; const incidents = previous ? workspace.incidents.map(old => old.id === previous.id ? item : old) : [...workspace.incidents, item]; void commit({ ...workspace, incidents }).then(ok => { if (ok) setIncidentId(null) }) }}>
          <h3>{incidentId ? 'Edit incident' : 'New incident'}</h3><div className="local-form-grid"><label>Service<select aria-label="Service" value={incidentServiceId} onChange={event => setIncidentServiceId(event.target.value)} disabled={disabled}>{workspace.services.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Severity<select aria-label="Severity" value={incidentSeverity} onChange={event => setIncidentSeverity(event.target.value as LocalIncidentSeverity)} disabled={disabled}>{severities.map(value => <option key={value} value={value}>{value.toUpperCase()}</option>)}</select></label></div><label>Title<input maxLength={200} required value={incidentTitle} onChange={event => setIncidentTitle(event.target.value)} disabled={disabled}/></label><label>Summary<textarea maxLength={5000} required value={incidentSummary} onChange={event => setIncidentSummary(event.target.value)} disabled={disabled}/></label><label>Status<select aria-label="Status" value={incidentStatus} onChange={event => setIncidentStatus(event.target.value as LocalIncidentStatus)} disabled={disabled}>{incidentStatuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><p className="local-help">Status changes in this form update the incident record. Use Add timeline update to publish a dated status change.</p><div className="local-form-actions"><button className="local-button local-button-primary" disabled={disabled} type="submit">Save incident</button><button className="local-button" disabled={disabled} onClick={() => setIncidentId(null)} type="button">Cancel</button></div>
        </form>}
        {sortedIncidents.length === 0 ? <p className="local-empty">No incidents recorded.</p> : <ol className="local-timeline">{sortedIncidents.map(incident => <li key={incident.id}><div className="local-incident-top"><time dateTime={incident.createdAt}>{when(incident.createdAt)}</time><span className="local-severity">{incident.severity.toUpperCase()}</span><span className={`local-status local-status-${incident.status}`}>{label(incident.status)}</span></div><p className="local-incident-service">{workspace.services.find(item => item.id === incident.serviceId)?.name}</p><h3>{incident.title}</h3><p>{incident.summary}</p><ol className="local-update-list" aria-label={`Updates for ${incident.title}`}>{incident.updates.map(update => <li key={update.id}><time dateTime={update.createdAt}>{when(update.createdAt)}</time><strong>{label(update.status)}</strong><p>{update.message}</p></li>)}</ol><div className="local-row-actions"><button className="local-link" disabled={disabled} onClick={() => { setUpdateId(incident.id); setUpdateStatus(incident.status); setUpdateMessage('') }} type="button">Add timeline update for {incident.title}</button><button className="local-link" disabled={disabled} onClick={() => editIncident(incident)} type="button">Edit {incident.title}</button><button className="local-link local-danger" disabled={disabled} onClick={() => { if (window.confirm(`Delete incident ${incident.title} and its ${count(incident.updates.length, 'timeline update')}?`)) void commit({ ...workspace, incidents: workspace.incidents.filter(item => item.id !== incident.id) }) }} type="button">Delete {incident.title}</button></div>{updateId === incident.id && <form aria-label={`New timeline update for ${incident.title}`} className="local-edit-form" onSubmit={event => { event.preventDefault(); const now = new Date().toISOString(); const updated: LocalIncident = { ...incident, status: updateStatus, updatedAt: now, updates: [...incident.updates, { id: crypto.randomUUID(), status: updateStatus, message: updateMessage.trim(), createdAt: now }] }; void commit({ ...workspace, incidents: workspace.incidents.map(item => item.id === incident.id ? updated : item) }).then(ok => { if (ok) setUpdateId(null) }) }}><h4>New timeline update</h4><label>Status<select aria-label="Status" value={updateStatus} onChange={event => setUpdateStatus(event.target.value as LocalIncidentStatus)} disabled={disabled}>{incidentStatuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><label>Message<textarea maxLength={5000} required value={updateMessage} onChange={event => setUpdateMessage(event.target.value)} disabled={disabled}/></label><p className="local-help">The update receives the current date and time. Selecting Resolved records that transition in the timeline.</p><div className="local-form-actions"><button className="local-button local-button-primary" disabled={disabled} type="submit">Save timeline update</button><button className="local-button" disabled={disabled} onClick={() => setUpdateId(null)} type="button">Cancel</button></div></form>}</li>)}</ol>}
      </section>
    </main>

    {importOpen && <div className="local-dialog-backdrop"><div aria-labelledby="local-import-heading" aria-modal="true" className="local-dialog" ref={dialogRef} role="dialog" tabIndex={-1}><h2 id="local-import-heading">Import status JSON</h2><p>Choose a status.json workspace backup. Importing replaces the saved title, services, incidents, and timeline updates.</p><label htmlFor="local-import-file">JSON file</label><input accept=".json,application/json" disabled={importBusy || busy} id="local-import-file" onChange={event => { const file = event.target.files?.[0]; setIncoming(null); setImportError(''); if (!file) return; setImportBusy(true); void importStatus(file).then(setIncoming).catch(cause => setImportError(errorText(cause))).finally(() => setImportBusy(false)) }} ref={fileRef} type="file"/>{importBusy && <p role="status">Checking file...</p>}{importError && <p className="local-error" role="alert">{importError}</p>}{incoming && <div className="local-import-preview"><h3>Replacement preview</h3><p>Saved workspace: {count(workspace.services.length, 'service')}, {count(workspace.incidents.length, 'incident')}, {count(workspace.incidents.reduce((sum, item) => sum + item.updates.length, 0), 'timeline update')}.</p><p>Imported workspace: {incoming.title}, {count(incoming.services.length, 'service')}, {count(incoming.incidents.length, 'incident')}, {count(incoming.incidents.reduce((sum, item) => sum + item.updates.length, 0), 'timeline update')}.</p><p>The saved workspace will be replaced.</p></div>}<div className="local-form-actions"><button id="local-replace" className="local-button local-button-primary" disabled={!incoming || importBusy || busy} onClick={() => { if (!incoming) return; void commit(incoming, 'Imported workspace saved in this browser.').then(ok => { if (ok) { setImportOpen(false); setIncoming(null); setServiceId(null); setIncidentId(null); setUpdateId(null); openerRef.current?.focus() } }) }} type="button">Replace saved workspace</button><button className="local-button" disabled={importBusy || busy} onClick={closeImport} type="button">Cancel import</button></div></div></div>}
  </div>
}

