import { useState } from 'react'
import { Download, FileUp, Pencil, Trash2, TriangleAlert } from 'lucide-react'
import {
  INCIDENT_STATUS_LABEL,
  RESOLVED_WINDOW_DAYS,
  SERVICE_STATUS_LABEL,
  SEVERITY_LABEL,
  computeHistory,
  isOpen,
  openIncidents,
  pluralize,
  recentlyResolved,
  resolvedAt,
  statusSentence,
  summarizeHistory,
} from './derive'
import {
  ConfirmDialog,
  ImportDialog,
  IncidentDialog,
  ServiceDialog,
  UpdateDialog,
  type DeclareValue,
  type Submit,
} from './dialogs'
import { downloadFile } from './files'
import { HistoryStrip } from './HistoryStrip'
import {
  addService,
  declareIncident,
  defaultContext,
  deleteIncident,
  deleteService,
  editIncident,
  postUpdate,
  serviceImpact,
  setTitle,
  updateService,
  type ServiceInput,
  type UpdateInput,
} from './ops'
import { INCIDENT_STATUSES, LIMITS, exportJson, type LocalIncident, type LocalIncidentStatus, type LocalService, type Workspace } from './status'
import { renderStatusHtml } from './statusHtml'
import { describePersistence } from './persistence'
import { useWorkspaceStore } from './useWorkspaceStore'
import './local.css'

type DialogState =
  | { kind: 'service'; id?: string }
  | { kind: 'incident'; id?: string }
  | { kind: 'update'; id: string; status: LocalIncidentStatus }
  | { kind: 'delete-service'; id: string }
  | { kind: 'delete-incident'; id: string }
  | { kind: 'import' }
  | { kind: 'clear' }

type Filter = 'all' | 'open' | 'resolved'
const FILTERS: Filter[] = ['all', 'open', 'resolved']

const when = (iso: string): string => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const clock = (date: Date): string => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

const DOT: Record<LocalService['status'], 'ok' | 'warn' | 'bad' | 'unknown'> = {
  operational: 'ok',
  degraded: 'warn',
  outage: 'bad',
  maintenance: 'unknown',
}

export function LocalStatus() {
  const store = useWorkspaceStore()
  const { workspace } = store
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [notice, setNotice] = useState('')
  const [titleEdit, setTitleEdit] = useState<{ base: string | undefined; text: string } | null>(null)
  const [titleError, setTitleError] = useState('')

  const savedTitle = workspace?.title
  // An edit only holds while the saved title it started from is still current; a save, a reload or an import shows the new title at once.
  const titleDraft = titleEdit !== null && titleEdit.base === savedTitle ? titleEdit.text : savedTitle ?? ''

  const close = () => setDialog(null)

  if (store.loading && !workspace) {
    return <main className="main-content"><p role="status">Loading your workspace...</p></main>
  }

  if (!workspace) {
    return (
      <main className="main-content local-recovery">
        <h1 className="timeline-heading" id="local-heading" tabIndex={-1}>Your saved workspace cannot be read</h1>
        <div className="alert alert-error" role="alert">
          <span className="alert-message"><TriangleAlert aria-hidden="true" size={16} strokeWidth={1.75} /> {store.loadError}</span>
        </div>
        <p>Nothing was changed. Try again, or clear the workspace to start over. Clearing deletes what is saved in this browser, and it cannot be undone.</p>
        <div className="local-button-row">
          <button className="btn btn-secondary" onClick={() => void store.reload()} type="button">Try again</button>
          <button className="btn btn-danger" onClick={() => setDialog({ kind: 'clear' })} type="button">Clear workspace</button>
        </div>
        {dialog?.kind === 'clear' && <ClearDialog onClear={store.clear} onClose={close} workspace={null} />}
      </main>
    )
  }

  const now = new Date()
  const sentence = statusSentence(workspace)
  const history = computeHistory(workspace, now)
  const open = openIncidents(workspace)
  const resolvedRecently = recentlyResolved(workspace, now)
  const disabled = store.busy
  const serviceName = (id: string) => workspace.services.find((service) => service.id === id)?.name ?? ''

  const incidents = [...workspace.incidents]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((incident) => filter === 'all' || (filter === 'open' ? isOpen(incident) : !isOpen(incident)))

  const submit = <T,>(message: string, edit: (current: Workspace, value: T) => Workspace): Submit<T> => async (value) => {
    const error = await store.apply((current) => edit(current, value))
    if (!error) setNotice(message)
    return error
  }

  const exportHtmlFile = () => {
    downloadFile('status.html', renderStatusHtml(workspace, new Date()), 'text/html;charset=utf-8')
    setNotice('status.html downloaded. Publish it on any static host, or open it from disk.')
  }
  const exportJsonFile = () => {
    downloadFile('status.json', exportJson(workspace, new Date().toISOString()), 'application/json')
    store.markBackedUp()
    setNotice('status.json downloaded. Import it later to keep editing.')
  }

  const dialogService = dialog && 'id' in dialog && dialog.id ? workspace.services.find((service) => service.id === dialog.id) : undefined
  const dialogIncident = dialog && 'id' in dialog && dialog.id ? workspace.incidents.find((incident) => incident.id === dialog.id) : undefined

  return (
    <div className="app-layout">
      <header className="masthead">
        <div className="masthead-bar">
          <p className="wordmark">PulseOps</p>
          <div className="masthead-actions">
            <button className="btn btn-secondary" disabled={disabled} onClick={() => setDialog({ kind: 'service' })} type="button">Register service</button>
            <button className="btn btn-primary" disabled={disabled || workspace.services.length === 0} onClick={() => setDialog({ kind: 'incident' })} type="button">Declare incident</button>
          </div>
        </div>

        <h1 aria-live="polite" className={`status-sentence tone-${sentence.tone}`} id="local-heading" tabIndex={-1}>{sentence.text}</h1>

        <dl aria-label="Status page summary" className="dateline">
          <div><dt>Services</dt><dd>{workspace.services.length}</dd></div>
          <div><dt>Open incidents</dt><dd>{open.length}</dd></div>
          <div><dt>Resolved, {RESOLVED_WINDOW_DAYS} days</dt><dd>{resolvedRecently.length}</dd></div>
        </dl>
      </header>

      <main className="main-content">
        {store.stale && (
          <div className="alert alert-info local-block" role="status">
            <span className="alert-message"><TriangleAlert aria-hidden="true" size={16} strokeWidth={1.75} /> This workspace was changed in another tab. Reload the saved version before editing, or your change will be refused.</span>
            <button className="btn btn-secondary" disabled={disabled} onClick={() => void store.reload()} type="button">Reload saved workspace</button>
          </div>
        )}

        <section aria-labelledby="publish-heading" className="publish">
          <div className="publish-copy">
            <h2 className="rail-heading" id="publish-heading">Publish</h2>
            <p className="publish-scope">PulseOps builds a status page from what you enter here. It does not monitor anything.</p>
            <output className="publish-note">{notice || (store.savedAt ? `Saved in this browser at ${clock(store.savedAt)}.` : 'Changes are saved in this browser as you make them.')}</output>
            {store.persistence !== 'unknown' && <p className="publish-storage">{describePersistence(store.persistence)}</p>}
            {store.unbackedChanges > 0 && (
              <p className="publish-backup">
                {pluralize(store.unbackedChanges, 'change')} since your last backup. Export status.json to keep a copy outside this browser.
              </p>
            )}
          </div>
          <form
            className="publish-title"
            onSubmit={(event) => {
              event.preventDefault()
              setTitleError('')
              void store.apply((current) => setTitle(current, titleDraft)).then((error) => {
                if (error) setTitleError(error)
                else setNotice('Page title saved.')
              })
            }}
          >
            <div className="form-group">
              <label htmlFor="local-title">Page title</label>
              <input id="local-title" maxLength={LIMITS.title} onChange={(event) => setTitleEdit({ base: savedTitle, text: event.target.value })} required value={titleDraft} />
            </div>
            <button className="btn btn-secondary" disabled={disabled || titleDraft.trim() === workspace.title} type="submit">Save title</button>
            {titleError && <p className="local-error" role="alert">{titleError}</p>}
          </form>
          <div className="publish-actions">
            <button className="btn btn-primary" onClick={exportHtmlFile} type="button"><Download aria-hidden="true" size={16} strokeWidth={1.75} /> Export status.html</button>
            <button className="btn btn-secondary" onClick={exportJsonFile} type="button"><Download aria-hidden="true" size={16} strokeWidth={1.75} /> Export status.json</button>
            <button className="btn btn-secondary" disabled={disabled} onClick={() => setDialog({ kind: 'import' })} type="button"><FileUp aria-hidden="true" size={16} strokeWidth={1.75} /> Import status.json</button>
            <button className="btn btn-danger" disabled={disabled} onClick={() => setDialog({ kind: 'clear' })} type="button">Clear workspace</button>
          </div>
        </section>

        <div className="newsroom">
          <section aria-labelledby="services-heading" className="service-rail">
            <h2 className="rail-heading" id="services-heading">Services</h2>
            <p className="rail-count">{pluralize(workspace.services.length, 'service')}</p>
            {workspace.services.length === 0 ? (
              <div className="empty-state" role="status">No services yet. Register one to start your status page.</div>
            ) : (
              <ul aria-label="Services" className="service-list">
                {workspace.services.map((service) => {
                  const cells = history.get(service.id) ?? []
                  const { incidentDays } = summarizeHistory(cells)
                  return (
                    <li aria-label={`${service.name}: ${service.status}`} className="service-item" key={service.id}>
                      <div className="service-line">
                        <span aria-hidden="true" className={`status-dot ${DOT[service.status]}`} />
                        <span className="service-name">{service.name}</span>
                      </div>
                      <div className="service-sub">
                        <span className={`status-text status-${service.status}`}>{SERVICE_STATUS_LABEL[service.status]}</span>
                        <span className="service-tier">{incidentDays === 0 ? 'No incident days' : pluralize(incidentDays, 'incident day')}</span>
                      </div>
                      <HistoryStrip cells={cells} />
                      <p className="service-description">{service.description}</p>
                      <div className="entry-actions">
                        <button aria-label={`Edit ${service.name}`} className="btn btn-sm btn-secondary" disabled={disabled} onClick={() => setDialog({ kind: 'service', id: service.id })} type="button"><Pencil aria-hidden="true" size={14} strokeWidth={1.75} /> Edit</button>
                        <button aria-label={`Delete ${service.name}`} className="btn btn-sm btn-danger" disabled={disabled} onClick={() => setDialog({ kind: 'delete-service', id: service.id })} type="button"><Trash2 aria-hidden="true" size={14} strokeWidth={1.75} /> Delete</button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="incidents-heading" className="timeline-region">
            <div className="timeline-head">
              <div>
                <h2 className="timeline-heading" id="incidents-heading">Incident timeline</h2>
                <p className="timeline-sub">{pluralize(incidents.length, 'incident')}, newest first.</p>
              </div>
              <div className="segmented" role="group" aria-label="Filter incidents by status">
                {FILTERS.map((value) => (
                  <button aria-pressed={filter === value} className={`segmented-btn ${filter === value ? 'active' : ''}`} key={value} onClick={() => setFilter(value)} type="button">
                    {value === 'all' ? 'All' : value === 'open' ? 'Open' : 'Resolved'}
                  </button>
                ))}
              </div>
            </div>

            {incidents.length === 0 ? (
              <div className="empty-state" role="status">
                {workspace.incidents.length === 0 ? 'No incidents recorded.' : 'No incidents match this filter.'}
              </div>
            ) : (
              <ol aria-label="Incident timeline" className="incident-timeline">
                {incidents.map((incident) => (
                  <IncidentEntry
                    disabled={disabled}
                    incident={incident}
                    key={incident.id}
                    onDelete={() => setDialog({ kind: 'delete-incident', id: incident.id })}
                    onEdit={() => setDialog({ kind: 'incident', id: incident.id })}
                    onResolve={() => setDialog({ kind: 'update', id: incident.id, status: 'resolved' })}
                    onUpdate={() => setDialog({ kind: 'update', id: incident.id, status: incident.status })}
                    service={serviceName(incident.serviceId)}
                  />
                ))}
              </ol>
            )}
          </section>
        </div>
      </main>

      {dialog?.kind === 'service' && (!dialog.id || dialogService) && (
        <ServiceDialog
          onClose={close}
          onSubmit={dialogService
            ? submit<ServiceInput>('Service saved.', (current, value) => updateService(current, dialogService.id, value))
            : submit<ServiceInput>('Service registered.', (current, value) => addService(current, value, defaultContext()))}
          service={dialogService}
        />
      )}

      {dialog?.kind === 'incident' && (!dialog.id || dialogIncident) && (
        <IncidentDialog
          incident={dialogIncident}
          onClose={close}
          onSubmit={dialogIncident
            ? submit<DeclareValue>('Incident saved.', (current, value) => editIncident(current, dialogIncident.id, value))
            : submit<DeclareValue>('Incident declared.', (current, value) => declareIncident(current, value, defaultContext()))}
          services={workspace.services}
        />
      )}

      {dialog?.kind === 'update' && dialogIncident && (
        <UpdateDialog
          incident={dialogIncident}
          initialStatus={dialog.status}
          onClose={close}
          onSubmit={submit<UpdateInput>(dialog.status === 'resolved' ? 'Incident resolved.' : 'Update posted.', (current, value) => postUpdate(current, dialogIncident.id, value, defaultContext()))}
        />
      )}

      {dialog?.kind === 'delete-service' && dialogService && (
        <ConfirmDialog
          confirmLabel="Delete service"
          eyebrow="Service"
          onClose={close}
          onConfirm={() => submit<void>(`Deleted ${dialogService.name}.`, (current) => deleteService(current, dialogService.id))()}
          title={`Delete ${dialogService.name}?`}
        >
          <DeleteServiceBody service={dialogService} workspace={workspace} />
        </ConfirmDialog>
      )}

      {dialog?.kind === 'delete-incident' && dialogIncident && (
        <ConfirmDialog
          confirmLabel="Delete incident"
          eyebrow="Incident"
          onClose={close}
          onConfirm={() => submit<void>('Incident deleted.', (current) => deleteIncident(current, dialogIncident.id))()}
          title={`Delete ${dialogIncident.title}?`}
        >
          <p className="modal-subtitle">
            This removes the incident and its {pluralize(dialogIncident.updates.length, 'timeline update')} from the page, the history strip and every export you make from now on. To keep the record, resolve the incident instead.
          </p>
        </ConfirmDialog>
      )}

      {dialog?.kind === 'import' && <ImportDialog current={workspace} onClose={close} onReplace={async (next) => {
        const error = await store.replace(next)
        if (!error) setNotice(`Imported ${next.title}.`)
        return error
      }} />}

      {dialog?.kind === 'clear' && <ClearDialog onClear={store.clear} onClose={close} workspace={workspace} />}
    </div>
  )
}

function DeleteServiceBody({ service, workspace }: { service: LocalService; workspace: Workspace }) {
  const impact = serviceImpact(workspace, service.id)
  return (
    <p className="modal-subtitle">
      {impact.incidents === 0
        ? `${service.name} has no incidents.`
        : `${service.name} has ${pluralize(impact.incidents, 'incident')} with ${pluralize(impact.updates, 'timeline update')}. They are deleted with it.`}
    </p>
  )
}

function ClearDialog({ workspace, onClear, onClose }: { workspace: Workspace | null; onClear: () => Promise<string | null>; onClose: () => void }) {
  return (
    <ConfirmDialog confirmLabel="Clear workspace" eyebrow="Workspace" onClose={onClose} onConfirm={onClear} title="Clear your workspace?">
      <p className="modal-subtitle">
        {workspace
          ? `This deletes ${pluralize(workspace.services.length, 'service')}, ${pluralize(workspace.incidents.length, 'incident')} and the page title from this browser. `
          : 'This deletes the unreadable saved data from this browser. '}
        It cannot be undone. Export status.json first if you want a copy.
      </p>
    </ConfirmDialog>
  )
}

interface IncidentEntryProps {
  incident: LocalIncident
  service: string
  disabled: boolean
  onUpdate: () => void
  onResolve: () => void
  onEdit: () => void
  onDelete: () => void
}

function IncidentEntry({ incident, service, disabled, onUpdate, onResolve, onEdit, onDelete }: IncidentEntryProps) {
  const open = isOpen(incident)
  const resolved = resolvedAt(incident)
  const step = INCIDENT_STATUSES.indexOf(incident.status)
  return (
    <li aria-label={`Incident: ${incident.title}`} className={`incident-entry ${open ? 'is-active' : 'is-resolved'}`}>
      <time className="incident-when" dateTime={incident.createdAt}>{when(incident.createdAt)}</time>
      <div className="incident-entry-header">
        <span className={`severity-badge severity-${incident.severity}`}>{SEVERITY_LABEL[incident.severity]}</span>
        <span className="incident-service">{service}</span>
      </div>
      <h3 className="incident-title">{incident.title}</h3>
      <p className="incident-summary">{incident.summary}</p>
      <div aria-label="Incident progress" className="status-steps" role="group">
        {INCIDENT_STATUSES.map((value, index) => (
          <span className={`step ${index <= step ? 'is-done' : ''} ${value === incident.status ? 'is-current' : ''}`} key={value}>{INCIDENT_STATUS_LABEL[value]}</span>
        ))}
      </div>
      {resolved && <p className="incident-summary">Resolved {when(resolved)}.</p>}
      {incident.updates.length > 0 && (
        <ul aria-label={`Updates for ${incident.title}`} className="incident-updates">
          {incident.updates.map((update) => (
            <li className="incident-update local-update" key={update.id}>
              <time className="update-time" dateTime={update.createdAt}>{when(update.createdAt)}</time>
              <span className="update-status">{INCIDENT_STATUS_LABEL[update.status]}</span>
              <span className="update-message">{update.message}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="entry-actions">
        <button aria-label={`Post update for ${incident.title}`} className="btn btn-sm btn-secondary" disabled={disabled} onClick={onUpdate} type="button">Post update</button>
        {open && <button aria-label={`Resolve ${incident.title}`} className="btn btn-sm btn-secondary" disabled={disabled} onClick={onResolve} type="button">Resolve</button>}
        <button aria-label={`Edit ${incident.title}`} className="btn btn-sm btn-secondary" disabled={disabled} onClick={onEdit} type="button"><Pencil aria-hidden="true" size={14} strokeWidth={1.75} /> Edit</button>
        <button aria-label={`Delete ${incident.title}`} className="btn btn-sm btn-danger" disabled={disabled} onClick={onDelete} type="button"><Trash2 aria-hidden="true" size={14} strokeWidth={1.75} /> Delete</button>
      </div>
    </li>
  )
}
