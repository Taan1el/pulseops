// The saved workspace and the status.json export share one shape. Everything
// that enters the app from a file or from browser storage passes through
// validateWorkspace, so the rest of the code can rely on these types.

export const SCHEMA = 'pulseops.status'
export const SCHEMA_VERSION = 1
export const MAX_FILE_BYTES = 4 * 1024 * 1024

export const SERVICE_STATUSES = ['operational', 'degraded', 'outage', 'maintenance'] as const
export const INCIDENT_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const
export const SEVERITIES = ['p1', 'p2', 'p3', 'p4'] as const

export type LocalServiceStatus = (typeof SERVICE_STATUSES)[number]
export type LocalIncidentStatus = (typeof INCIDENT_STATUSES)[number]
export type LocalIncidentSeverity = (typeof SEVERITIES)[number]

export interface LocalService {
  id: string
  name: string
  description: string
  status: LocalServiceStatus
}

export interface LocalIncidentUpdate {
  id: string
  status: LocalIncidentStatus
  message: string
  createdAt: string
}

export interface LocalIncident {
  id: string
  serviceId: string
  title: string
  summary: string
  severity: LocalIncidentSeverity
  status: LocalIncidentStatus
  createdAt: string
  updatedAt: string
  updates: LocalIncidentUpdate[]
}

export interface Workspace {
  schema: typeof SCHEMA
  version: typeof SCHEMA_VERSION
  title: string
  services: LocalService[]
  incidents: LocalIncident[]
}

export const LIMITS = {
  services: 100,
  incidents: 1000,
  updatesPerIncident: 100,
  updatesTotal: 10000,
  title: 200,
  serviceName: 100,
  serviceDescription: 1000,
  incidentTitle: 200,
  text: 5000,
} as const

export function emptyWorkspace(): Workspace {
  return { schema: SCHEMA, version: SCHEMA_VERSION, title: 'Our service status', services: [], incidents: [] }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object`)
  return value as Record<string, unknown>
}

function text(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${path} must be non-empty text`)
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new Error(`${path} contains control characters`)
  if (value.length > max) throw new Error(`${path} must be at most ${max} characters`)
  return value
}

function identifier(value: unknown, path: string): string {
  const result = text(value, path, 200)
  if (/[\u0000-\u001f\u007f]/.test(result)) throw new Error(`${path} contains control characters`)
  if (result.trim() !== result) throw new Error(`${path} must not have surrounding whitespace`)
  return result
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new Error(`${path} must be one of ${allowed.join(', ')}`)
  }
  return value as T
}

function timestamp(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) {
    throw new Error(`${path} must be a UTC timestamp such as 2026-11-16T08:00:00.000Z`)
  }
  const parsed = new Date(value)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value) throw new Error(`${path} must be a real calendar date`)
  return value
}

/** Checks an already parsed value and returns a clean copy with unknown fields removed. */
export function validateWorkspace(input: unknown): Workspace {
  const root = record(input, 'status.json')
  if (root.schema !== SCHEMA) throw new Error(`schema must be "${SCHEMA}"`)
  if (root.version !== SCHEMA_VERSION) throw new Error(`version must be ${SCHEMA_VERSION}`)
  const title = text(root.title, 'title', LIMITS.title)
  if (root.generatedAt !== undefined) timestamp(root.generatedAt, 'generatedAt')
  if (!Array.isArray(root.services) || root.services.length > LIMITS.services) {
    throw new Error(`services must be an array with at most ${LIMITS.services} services`)
  }
  if (!Array.isArray(root.incidents) || root.incidents.length > LIMITS.incidents) {
    throw new Error(`incidents must be an array with at most ${LIMITS.incidents} incidents`)
  }

  const ids = new Set<string>()
  const uniqueId = (value: unknown, path: string) => {
    const result = identifier(value, path)
    if (ids.has(result)) throw new Error(`${path} duplicates the id "${result}"`)
    ids.add(result)
    return result
  }

  const services = root.services.map((item, index): LocalService => {
    const path = `services[${index}]`
    const value = record(item, path)
    return {
      id: uniqueId(value.id, `${path}.id`),
      name: text(value.name, `${path}.name`, LIMITS.serviceName),
      description: text(value.description, `${path}.description`, LIMITS.serviceDescription),
      status: oneOf(value.status, SERVICE_STATUSES, `${path}.status`),
    }
  })
  const serviceIds = new Set(services.map((service) => service.id))

  let totalUpdates = 0
  const incidents = root.incidents.map((item, index): LocalIncident => {
    const path = `incidents[${index}]`
    const value = record(item, path)
    const status = oneOf(value.status, INCIDENT_STATUSES, `${path}.status`)
    if (!Array.isArray(value.updates) || value.updates.length > LIMITS.updatesPerIncident) {
      throw new Error(`${path}.updates must be an array with at most ${LIMITS.updatesPerIncident} updates`)
    }
    totalUpdates += value.updates.length
    if (totalUpdates > LIMITS.updatesTotal) throw new Error(`a status page may contain at most ${LIMITS.updatesTotal} updates`)

    const id = uniqueId(value.id, `${path}.id`)
    const serviceId = identifier(value.serviceId, `${path}.serviceId`)
    if (!serviceIds.has(serviceId)) throw new Error(`${path}.serviceId "${serviceId}" does not match any service id`)
    const createdAt = timestamp(value.createdAt, `${path}.createdAt`)
    const updatedAt = timestamp(value.updatedAt, `${path}.updatedAt`)
    if (updatedAt < createdAt) throw new Error(`${path}.updatedAt must not be earlier than createdAt`)

    let previous = createdAt
    const updates = value.updates.map((update, updateIndex): LocalIncidentUpdate => {
      const updatePath = `${path}.updates[${updateIndex}]`
      const updateValue = record(update, updatePath)
      const result: LocalIncidentUpdate = {
        id: uniqueId(updateValue.id, `${updatePath}.id`),
        status: oneOf(updateValue.status, INCIDENT_STATUSES, `${updatePath}.status`),
        message: text(updateValue.message, `${updatePath}.message`, LIMITS.text),
        createdAt: timestamp(updateValue.createdAt, `${updatePath}.createdAt`),
      }
      if (result.createdAt < previous || result.createdAt > updatedAt) {
        throw new Error(`${updatePath}.createdAt must fall between the previous update and the incident updatedAt`)
      }
      previous = result.createdAt
      return result
    })

    return {
      id,
      serviceId,
      title: text(value.title, `${path}.title`, LIMITS.incidentTitle),
      summary: text(value.summary, `${path}.summary`, LIMITS.text),
      severity: oneOf(value.severity, SEVERITIES, `${path}.severity`),
      status,
      createdAt,
      updatedAt,
      updates,
    }
  })

  return { schema: SCHEMA, version: SCHEMA_VERSION, title, services, incidents }
}

export function parseWorkspace(input: string): Workspace {
  if (typeof input !== 'string') throw new Error('the file must be text')
  if (new TextEncoder().encode(input).byteLength > MAX_FILE_BYTES) throw new Error('the file exceeds the 4 MiB limit')
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    throw new Error('the file is not valid JSON')
  }
  return validateWorkspace(parsed)
}

/** The status.json export: the workspace plus the time it was written. */
export function exportJson(workspace: Workspace, generatedAt: string): string {
  const checked = validateWorkspace(workspace)
  return `${JSON.stringify({
    schema: checked.schema,
    version: checked.version,
    generatedAt,
    title: checked.title,
    services: checked.services,
    incidents: checked.incidents,
  }, null, 2)}\n`
}

export function countUpdates(workspace: Workspace): number {
  return workspace.incidents.reduce((sum, incident) => sum + incident.updates.length, 0)
}
