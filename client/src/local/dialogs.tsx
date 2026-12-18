import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { ErrorSummary, type FormProblem } from '../components/ErrorSummary'
import { importStatus } from './importStatus'
import { INCIDENT_STATUS_LABEL, SERVICE_STATUS_LABEL, SEVERITY_LABEL, pluralize } from './derive'
import type { IncidentInput, ServiceInput, UpdateInput } from './ops'
import {
  INCIDENT_STATUSES,
  LIMITS,
  SERVICE_STATUSES,
  SEVERITIES,
  countUpdates,
  type LocalIncident,
  type LocalIncidentSeverity,
  type LocalIncidentStatus,
  type LocalService,
  type LocalServiceStatus,
  type Workspace,
} from './status'

/** Resolves to an error message to show in the dialog, or null when the change was saved. */
export type Submit<T> = (value: T) => Promise<string | null>

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

interface DialogProps {
  title: string
  eyebrow: string
  onClose: () => void
  /** While true the dialog cannot be dismissed, for example during a save or file check. */
  locked?: boolean
  children: ReactNode
}

/**
 * A modal dialog. Focus moves into it, Tab stays inside it, Escape closes it
 * unless it is locked, and focus returns to the control that opened it.
 */
export function Dialog({ title, eyebrow, onClose, locked = false, children }: DialogProps) {
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  const lockedRef = useRef(locked)
  const closeRef = useRef(onClose)
  lockedRef.current = locked
  closeRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = ref.current
    const focusables = () => Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    const preferred = dialog?.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)')
    ;(preferred ?? focusables().find((element) => !element.hasAttribute('data-dialog-close')) ?? dialog)?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!lockedRef.current) closeRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!dialog.contains(active) || active === dialog) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      // The opener may have been removed by the change (a deleted row): fall back to the page heading.
      const target = opener?.isConnected && !(opener as HTMLButtonElement).disabled ? opener : document.getElementById('local-heading')
      target?.focus()
    }
  }, [])

  return (
    <div className="modal-backdrop" role="presentation">
      <div aria-labelledby={titleId} aria-modal="true" className="modal-content" ref={ref} role="dialog" tabIndex={-1}>
        <div className="modal-header">
          <div>
            <span className="modal-eyebrow">{eyebrow}</span>
            <h2 id={titleId}>{title}</h2>
          </div>
          <button aria-label="Close dialog" className="icon-btn" data-dialog-close="" disabled={locked} onClick={onClose} type="button">
            <X aria-hidden="true" size={18} strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** One message for the whole dialog, shown in the same summary as field problems. */
function ErrorLine({ message, field }: { message: string; field?: string }) {
  // A new list is what pulls focus to the summary, so it only changes when the message does.
  const problems = useMemo(() => (message ? [{ field, message }] : []), [message, field])
  return <ErrorSummary problems={problems} />
}

/**
 * Shared submit handling. Problems found before saving (`found`) are listed with links to their fields
 * and nothing is sent. Otherwise the save runs, its error is listed, and the dialog closes on success.
 * Entered values stay in place either way.
 */
function useSubmit<T>(submit: Submit<T>, onClose: () => void) {
  const [problems, setProblems] = useState<FormProblem[]>([])
  const [pending, setPending] = useState(false)
  const run = async (value: T, found: FormProblem[] = []) => {
    if (found.length > 0) {
      setProblems(found)
      return
    }
    setPending(true)
    setProblems([])
    const message = await submit(value)
    setPending(false)
    if (message) setProblems([{ message }])
    else onClose()
  }
  return { problems, pending, run }
}

interface FormActionsProps {
  onClose: () => void
  pending: boolean
  submitLabel: string
}

function FormActions({ onClose, pending, submitLabel }: FormActionsProps) {
  return (
    <div className="modal-actions">
      <button className="btn btn-secondary" disabled={pending} onClick={onClose} type="button">Cancel</button>
      <button className="btn btn-primary" disabled={pending} type="submit">{pending ? 'Saving...' : submitLabel}</button>
    </div>
  )
}

export function ServiceDialog({ service, onSubmit, onClose }: { service?: LocalService; onSubmit: Submit<ServiceInput>; onClose: () => void }) {
  const [name, setName] = useState(service?.name ?? '')
  const [description, setDescription] = useState(service?.description ?? '')
  const [status, setStatus] = useState<LocalServiceStatus>(service?.status ?? 'operational')
  const { problems, pending, run } = useSubmit(onSubmit, onClose)
  const ids = { name: useId(), description: useId(), status: useId() }

  return (
    <Dialog eyebrow="Service" locked={pending} onClose={onClose} title={service ? 'Edit service' : 'Register service'}>
      <ErrorSummary problems={problems} />
      <form
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          const found: FormProblem[] = []
          if (!name.trim()) found.push({ field: ids.name, message: 'Enter a service name.' })
          if (!description.trim()) found.push({ field: ids.description, message: 'Enter a description of what the service does.' })
          void run({ name, description, status }, found)
        }}
      >
        <div className="form-group">
          <label htmlFor={ids.name}>Name *</label>
          <input data-autofocus="" id={ids.name} maxLength={LIMITS.serviceName} onChange={(event) => setName(event.target.value)} required value={name} />
        </div>
        <div className="form-group">
          <label htmlFor={ids.description}>Description *</label>
          <textarea id={ids.description} maxLength={LIMITS.serviceDescription} onChange={(event) => setDescription(event.target.value)} required value={description} />
        </div>
        <div className="form-group">
          <label htmlFor={ids.status}>Current status *</label>
          <select id={ids.status} onChange={(event) => setStatus(event.target.value as LocalServiceStatus)} value={status}>
            {SERVICE_STATUSES.map((value) => <option key={value} value={value}>{SERVICE_STATUS_LABEL[value]}</option>)}
          </select>
        </div>
        <p className="field-hint">You set the status by hand. PulseOps does not check the service.</p>
        <FormActions onClose={onClose} pending={pending} submitLabel="Save service" />
      </form>
    </Dialog>
  )
}

export interface DeclareValue extends IncidentInput { startedAt?: Date }

interface IncidentDialogProps {
  services: LocalService[]
  incident?: LocalIncident
  onSubmit: Submit<DeclareValue>
  onClose: () => void
}

export function IncidentDialog({ services, incident, onSubmit, onClose }: IncidentDialogProps) {
  const [serviceId, setServiceId] = useState(incident?.serviceId ?? services[0]?.id ?? '')
  const [title, setTitle] = useState(incident?.title ?? '')
  const [severity, setSeverity] = useState<LocalIncidentSeverity>(incident?.severity ?? 'p3')
  const [summary, setSummary] = useState(incident?.summary ?? '')
  const [startedAt, setStartedAt] = useState('')
  const { problems, pending, run } = useSubmit(onSubmit, onClose)
  const ids = { title: useId(), service: useId(), severity: useId(), summary: useId(), started: useId() }

  return (
    <Dialog eyebrow="Incident" locked={pending} onClose={onClose} title={incident ? 'Edit incident' : 'Declare incident'}>
      <ErrorSummary problems={problems} />
      <form
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          const found: FormProblem[] = []
          if (!title.trim()) found.push({ field: ids.title, message: 'Enter an incident title.' })
          if (!summary.trim()) found.push({ field: ids.summary, message: 'Enter a summary of what is happening and who is affected.' })
          if (startedAt && !(new Date(startedAt).getTime() <= Date.now())) {
            found.push({ field: ids.started, message: 'The start time is in the future or not a valid date. Choose a time that has passed, or leave it empty to start now.' })
          }
          void run({ serviceId, title, severity, summary, startedAt: startedAt ? new Date(startedAt) : undefined }, found)
        }}
      >
        <div className="form-group">
          <label htmlFor={ids.title}>Incident title *</label>
          <input data-autofocus="" id={ids.title} maxLength={LIMITS.incidentTitle} onChange={(event) => setTitle(event.target.value)} required value={title} />
        </div>
        <div className="form-row">
          <div className="form-group">
            <label htmlFor={ids.service}>Affected service *</label>
            <select id={ids.service} onChange={(event) => setServiceId(event.target.value)} value={serviceId}>
              {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor={ids.severity}>Severity *</label>
            <select id={ids.severity} onChange={(event) => setSeverity(event.target.value as LocalIncidentSeverity)} value={severity}>
              {SEVERITIES.map((value) => <option key={value} value={value}>{SEVERITY_LABEL[value]}</option>)}
            </select>
          </div>
        </div>
        <div className="form-group">
          <label htmlFor={ids.summary}>Summary *</label>
          <textarea id={ids.summary} maxLength={LIMITS.text} onChange={(event) => setSummary(event.target.value)} required value={summary} />
        </div>
        {!incident && (
          <div className="form-group">
            <label htmlFor={ids.started}>Started at (your local time)</label>
            <input id={ids.started} onChange={(event) => setStartedAt(event.target.value)} type="datetime-local" value={startedAt} />
            <p className="field-hint">Leave empty to start now. Set an earlier time to record an incident that already happened.</p>
          </div>
        )}
        <FormActions onClose={onClose} pending={pending} submitLabel={incident ? 'Save incident' : 'Declare incident'} />
      </form>
    </Dialog>
  )
}

interface UpdateDialogProps {
  incident: LocalIncident
  initialStatus: LocalIncidentStatus
  onSubmit: Submit<UpdateInput>
  onClose: () => void
}

export function UpdateDialog({ incident, initialStatus, onSubmit, onClose }: UpdateDialogProps) {
  const [status, setStatus] = useState<LocalIncidentStatus>(initialStatus)
  const [message, setMessage] = useState('')
  const { problems, pending, run } = useSubmit(onSubmit, onClose)
  const ids = { status: useId(), message: useId() }

  return (
    <Dialog eyebrow={incident.title} locked={pending} onClose={onClose} title={initialStatus === 'resolved' ? 'Resolve incident' : 'Post timeline update'}>
      <ErrorSummary problems={problems} />
      <form
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void run({ status, message }, message.trim() ? [] : [{ field: ids.message, message: 'Enter the update message that readers of the status page will see.' }])
        }}
      >
        <div className="form-group">
          <label htmlFor={ids.status}>New status *</label>
          <select id={ids.status} onChange={(event) => setStatus(event.target.value as LocalIncidentStatus)} value={status}>
            {INCIDENT_STATUSES.map((value) => <option key={value} value={value}>{INCIDENT_STATUS_LABEL[value]}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor={ids.message}>Update message *</label>
          <textarea data-autofocus="" id={ids.message} maxLength={LIMITS.text} onChange={(event) => setMessage(event.target.value)} required value={message} />
        </div>
        <p className="field-hint">The update is stamped with the current time and shown on the status page.</p>
        <FormActions onClose={onClose} pending={pending} submitLabel="Post update" />
      </form>
    </Dialog>
  )
}

interface ConfirmDialogProps {
  title: string
  eyebrow: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => Promise<string | null>
  onClose: () => void
}

/** Asks before something is removed. Focus starts on Cancel so Enter cannot delete by accident. */
export function ConfirmDialog({ title, eyebrow, children, confirmLabel, onConfirm, onClose }: ConfirmDialogProps) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const confirm = async () => {
    setPending(true)
    setError('')
    const message = await onConfirm()
    setPending(false)
    if (message) setError(message)
    else onClose()
  }
  return (
    <Dialog eyebrow={eyebrow} locked={pending} onClose={onClose} title={title}>
      <ErrorLine message={error} />
      {children}
      <div className="modal-actions">
        <button className="btn btn-secondary" data-autofocus="" disabled={pending} onClick={onClose} type="button">Cancel</button>
        <button className="btn btn-danger" disabled={pending} onClick={() => void confirm()} type="button">{pending ? 'Working...' : confirmLabel}</button>
      </div>
    </Dialog>
  )
}

function Counts({ workspace }: { workspace: Workspace }) {
  return <>{pluralize(workspace.services.length, 'service')}, {pluralize(workspace.incidents.length, 'incident')}, {pluralize(countUpdates(workspace), 'timeline update')}</>
}

interface ImportDialogProps {
  current: Workspace
  onReplace: (next: Workspace) => Promise<string | null>
  onClose: () => void
}

/** Reads a status.json file, then states what will be replaced before anything is saved. */
export function ImportDialog({ current, onReplace, onClose }: ImportDialogProps) {
  const [incoming, setIncoming] = useState<Workspace | null>(null)
  const [fileName, setFileName] = useState('')
  const [checking, setChecking] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [error, setError] = useState('')
  const fileId = useId()
  const replaceRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (incoming) replaceRef.current?.focus()
  }, [incoming])

  const choose = (file: File | undefined) => {
    setIncoming(null)
    setError('')
    if (!file) return
    setFileName(file.name)
    setChecking(true)
    importStatus(file)
      .then(setIncoming)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The file could not be read.'))
      .finally(() => setChecking(false))
  }

  const replace = async () => {
    if (!incoming) return
    setReplacing(true)
    const message = await onReplace(incoming)
    setReplacing(false)
    if (message) setError(message)
    else onClose()
  }

  const locked = checking || replacing
  return (
    <Dialog eyebrow="Backup" locked={locked} onClose={onClose} title="Import status.json">
      <p className="modal-subtitle">Choose a status.json file exported from PulseOps. The file is read in this browser and goes nowhere else.</p>
      <ErrorLine field={fileId} message={error} />
      <div className="form-group">
        <label htmlFor={fileId}>status.json file</label>
        <input accept=".json,application/json" data-autofocus="" disabled={locked} id={fileId} onChange={(event) => choose(event.target.files?.[0])} type="file" />
      </div>
      {checking && <p className="field-hint" role="status">Checking {fileName}...</p>}
      {incoming && (
        <div className="import-preview">
          <h3>This replaces your saved workspace</h3>
          <p>Saved now: <Counts workspace={current} />.</p>
          <p>In {fileName}: {incoming.title}, <Counts workspace={incoming} />.</p>
          <p>The saved workspace cannot be restored afterwards. Export status.json first if you want to keep it.</p>
        </div>
      )}
      <div className="modal-actions">
        <button className="btn btn-secondary" disabled={locked} onClick={onClose} type="button">Cancel</button>
        <button className="btn btn-danger" disabled={!incoming || locked} onClick={() => void replace()} ref={replaceRef} type="button">Replace saved workspace</button>
      </div>
    </Dialog>
  )
}
