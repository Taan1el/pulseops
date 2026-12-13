// Edits to a workspace as pure functions. Each returns a new workspace that has
// passed the same validation as an imported file, or throws an EditError whose
// message is safe to show next to the form.

import {
  LIMITS,
  validateWorkspace,
  type LocalIncident,
  type LocalIncidentSeverity,
  type LocalIncidentStatus,
  type LocalService,
  type LocalServiceStatus,
  type Workspace,
} from './status'

export class EditError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EditError'
  }
}

export interface Context {
  now: Date
  newId: () => string
}

export const defaultContext = (): Context => ({ now: new Date(), newId: () => crypto.randomUUID() })

function check(workspace: Workspace): Workspace {
  try {
    return validateWorkspace(workspace)
  } catch (error) {
    throw new EditError(error instanceof Error ? error.message : 'The change is not valid.')
  }
}

function required(value: string, label: string, max: number): string {
  const trimmed = value.trim()
  if (!trimmed) throw new EditError(`${label} is required.`)
  if (trimmed.length > max) throw new EditError(`${label} must be at most ${max} characters.`)
  return trimmed
}

const findService = (workspace: Workspace, id: string): LocalService => {
  const service = workspace.services.find((item) => item.id === id)
  if (!service) throw new EditError('That service no longer exists.')
  return service
}

const findIncident = (workspace: Workspace, id: string): LocalIncident => {
  const incident = workspace.incidents.find((item) => item.id === id)
  if (!incident) throw new EditError('That incident no longer exists.')
  return incident
}

export function setTitle(workspace: Workspace, title: string): Workspace {
  return check({ ...workspace, title: required(title, 'Page title', LIMITS.title) })
}

export interface ServiceInput {
  name: string
  description: string
  status: LocalServiceStatus
}

function cleanService(input: ServiceInput): ServiceInput {
  return {
    name: required(input.name, 'Name', LIMITS.serviceName),
    description: required(input.description, 'Description', LIMITS.serviceDescription),
    status: input.status,
  }
}

export function addService(workspace: Workspace, input: ServiceInput, context: Context): Workspace {
  const clean = cleanService(input)
  if (workspace.services.length >= LIMITS.services) throw new EditError(`A status page can list at most ${LIMITS.services} services.`)
  const lower = clean.name.toLowerCase()
  if (workspace.services.some((service) => service.name.toLowerCase() === lower)) {
    throw new EditError(`A service named "${clean.name}" already exists.`)
  }
  return check({ ...workspace, services: [...workspace.services, { id: context.newId(), ...clean }] })
}

export function updateService(workspace: Workspace, id: string, input: ServiceInput): Workspace {
  findService(workspace, id)
  const clean = cleanService(input)
  const lower = clean.name.toLowerCase()
  if (workspace.services.some((service) => service.id !== id && service.name.toLowerCase() === lower)) {
    throw new EditError(`A service named "${clean.name}" already exists.`)
  }
  return check({
    ...workspace,
    services: workspace.services.map((service) => (service.id === id ? { id, ...clean } : service)),
  })
}

export interface ServiceImpact {
  incidents: number
  updates: number
}

/** What deleting a service would also remove. */
export function serviceImpact(workspace: Workspace, id: string): ServiceImpact {
  const incidents = workspace.incidents.filter((incident) => incident.serviceId === id)
  return { incidents: incidents.length, updates: incidents.reduce((sum, incident) => sum + incident.updates.length, 0) }
}

/** Removes a service together with its incidents, which could not stand on their own. */
export function deleteService(workspace: Workspace, id: string): Workspace {
  findService(workspace, id)
  return check({
    ...workspace,
    services: workspace.services.filter((service) => service.id !== id),
    incidents: workspace.incidents.filter((incident) => incident.serviceId !== id),
  })
}

export interface IncidentInput {
  serviceId: string
  title: string
  summary: string
  severity: LocalIncidentSeverity
}

export function declareIncident(
  workspace: Workspace,
  input: IncidentInput & { startedAt?: Date },
  context: Context,
): Workspace {
  findService(workspace, input.serviceId)
  if (workspace.incidents.length >= LIMITS.incidents) throw new EditError(`A status page can hold at most ${LIMITS.incidents} incidents.`)
  const startedAt = input.startedAt ?? context.now
  if (!Number.isFinite(startedAt.getTime())) throw new EditError('Start time is not a valid date.')
  if (startedAt.getTime() > context.now.getTime()) throw new EditError('Start time cannot be in the future.')
  const iso = startedAt.toISOString()
  const incident: LocalIncident = {
    id: context.newId(),
    serviceId: input.serviceId,
    title: required(input.title, 'Title', LIMITS.incidentTitle),
    summary: required(input.summary, 'Summary', LIMITS.text),
    severity: input.severity,
    status: 'investigating',
    createdAt: iso,
    updatedAt: iso,
    updates: [],
  }
  return check({ ...workspace, incidents: [...workspace.incidents, incident] })
}

/** Changes the descriptive fields. Status changes go through postUpdate so they stay on the timeline. */
export function editIncident(workspace: Workspace, id: string, input: IncidentInput): Workspace {
  findIncident(workspace, id)
  findService(workspace, input.serviceId)
  const clean = {
    serviceId: input.serviceId,
    title: required(input.title, 'Title', LIMITS.incidentTitle),
    summary: required(input.summary, 'Summary', LIMITS.text),
    severity: input.severity,
  }
  return check({
    ...workspace,
    incidents: workspace.incidents.map((incident) => (incident.id === id ? { ...incident, ...clean } : incident)),
  })
}

export interface UpdateInput {
  status: LocalIncidentStatus
  message: string
}

export function postUpdate(workspace: Workspace, incidentId: string, input: UpdateInput, context: Context): Workspace {
  const incident = findIncident(workspace, incidentId)
  if (incident.updates.length >= LIMITS.updatesPerIncident) {
    throw new EditError(`An incident can have at most ${LIMITS.updatesPerIncident} updates.`)
  }
  // Never stamp an update earlier than what the incident already records.
  const at = context.now.toISOString() > incident.updatedAt ? context.now.toISOString() : incident.updatedAt
  const updated: LocalIncident = {
    ...incident,
    status: input.status,
    updatedAt: at,
    updates: [
      ...incident.updates,
      { id: context.newId(), status: input.status, message: required(input.message, 'Message', LIMITS.text), createdAt: at },
    ],
  }
  return check({ ...workspace, incidents: workspace.incidents.map((item) => (item.id === incidentId ? updated : item)) })
}

export function deleteIncident(workspace: Workspace, id: string): Workspace {
  findIncident(workspace, id)
  return check({ ...workspace, incidents: workspace.incidents.filter((incident) => incident.id !== id) })
}
