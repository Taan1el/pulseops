export type LocalServiceStatus = 'operational' | 'degraded' | 'outage' | 'maintenance'
export type LocalIncidentSeverity = 'p1' | 'p2' | 'p3' | 'p4'
export type LocalIncidentStatus = 'investigating' | 'identified' | 'monitoring' | 'resolved'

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
  version: 1
  title: string
  services: LocalService[]
  incidents: LocalIncident[]
}

const MAX_BYTES = 4 * 1024 * 1024
const serviceStatuses = new Set<LocalServiceStatus>(['operational', 'degraded', 'outage', 'maintenance'])
const incidentStatuses = new Set<LocalIncidentStatus>(['investigating', 'identified', 'monitoring', 'resolved'])
const severities = new Set<LocalIncidentSeverity>(['p1', 'p2', 'p3', 'p4'])

export function emptyWorkspace(): Workspace {
  return { version: 1, title: 'Our service status', services: [], incidents: [] }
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

function id(value: unknown, path: string): string {
  const result = text(value, path, 200)
  if (/[\u0000-\u001f\u007f]/.test(result)) throw new Error(`${path} contains control characters`)
  if (result.trim() !== result) throw new Error(`${path} must not have surrounding whitespace`)
  return result
}

function enumValue<T extends string>(value: unknown, allowed: Set<T>, path: string): T {
  if (typeof value !== 'string' || !allowed.has(value as T)) throw new Error(`${path} has an invalid value`)
  return value as T
}

function timestamp(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) {
    throw new Error(`${path} must be a canonical ISO timestamp in UTC`)
  }
  const parsed = new Date(value)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value) throw new Error(`${path} must be a valid date`)
  return value
}

export function parseWorkspace(input: string): Workspace {
  if (typeof input !== 'string') throw new Error('Workspace input must be text')
  if (new TextEncoder().encode(input).byteLength > MAX_BYTES) throw new Error('Workspace file exceeds the 4 MiB limit')
  let parsed: unknown
  try { parsed = JSON.parse(input) } catch { throw new Error('Workspace file must contain valid JSON') }
  const root = record(parsed, 'Workspace')
  if (root.version !== 1) throw new Error('Workspace.version must be 1')
  const title = text(root.title, 'Workspace.title', 200)
  if (!Array.isArray(root.services) || root.services.length > 100) throw new Error('Workspace.services must be an array with at most 100 services')
  if (!Array.isArray(root.incidents) || root.incidents.length > 1000) throw new Error('Workspace.incidents must be an array with at most 1000 incidents')

  const ids = new Set<string>()
  const addId = (value: unknown, path: string) => {
    const result = id(value, path)
    if (ids.has(result)) throw new Error(`${path} duplicates an existing ID`)
    ids.add(result)
    return result
  }
  const services = root.services.map((item, index): LocalService => {
    const path = `Workspace.services[${index}]`
    const value = record(item, path)
    return {
      id: addId(value.id, `${path}.id`),
      name: text(value.name, `${path}.name`, 100),
      description: text(value.description, `${path}.description`, 1000),
      status: enumValue(value.status, serviceStatuses, `${path}.status`),
    }
  })
  const serviceIds = new Set(services.map((service) => service.id))
  let totalUpdates = 0
  const incidents = root.incidents.map((item, index): LocalIncident => {
    const path = `Workspace.incidents[${index}]`
    const value = record(item, path)
    const incidentStatus = enumValue(value.status, incidentStatuses, `${path}.status`)
    if (!Array.isArray(value.updates) || value.updates.length > 100) throw new Error(`${path}.updates must be an array with at most 100 updates`)
    totalUpdates += value.updates.length
    if (totalUpdates > 10000) throw new Error('Workspace may contain at most 10000 updates')
    const updates = value.updates.map((update, updateIndex): LocalIncidentUpdate => {
      const updatePath = `${path}.updates[${updateIndex}]`
      const updateValue = record(update, updatePath)
      return {
        id: addId(updateValue.id, `${updatePath}.id`),
        status: enumValue(updateValue.status, incidentStatuses, `${updatePath}.status`),
        message: text(updateValue.message, `${updatePath}.message`, 5000),
        createdAt: timestamp(updateValue.createdAt, `${updatePath}.createdAt`),
      }
    })
    const serviceId = id(value.serviceId, `${path}.serviceId`)
    if (!serviceIds.has(serviceId)) throw new Error(`${path}.serviceId does not reference a service`)
    const createdAt = timestamp(value.createdAt, `${path}.createdAt`)
    const updatedAt = timestamp(value.updatedAt, `${path}.updatedAt`)
    if (updatedAt < createdAt) throw new Error(`${path}.updatedAt precedes creation`)
    let previous = createdAt
    for (const update of updates) {
      if (update.createdAt < previous || update.createdAt > updatedAt) throw new Error(`${path}.updates must be chronological and within the incident dates`)
      previous = update.createdAt
    }
    return {
      id: addId(value.id, `${path}.id`), serviceId,
      title: text(value.title, `${path}.title`, 200),
      summary: text(value.summary, `${path}.summary`, 5000),
      severity: enumValue(value.severity, severities, `${path}.severity`), status: incidentStatus,
      createdAt, updatedAt, updates,
    }
  })
  return { version: 1, title, services, incidents }
}

export function overallStatus(workspace: Workspace): string {
  if (!workspace.services.length) return 'No services configured'
  const order: Record<LocalServiceStatus, number> = { operational: 0, maintenance: 1, degraded: 2, outage: 3 }
  let worst: LocalServiceStatus = 'operational'
  for (const service of workspace.services) if (order[service.status] > order[worst]) worst = service.status
  for (const incident of workspace.incidents) {
    if (incident.status === 'resolved') continue
    if (incident.severity === 'p1') worst = 'outage'
    else if (order[worst] < order.degraded) worst = 'degraded'
  }
  return ({ operational: 'Operational', maintenance: 'Maintenance', degraded: 'Degraded', outage: 'Outage' })[worst]
}

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => htmlEntities[char])

export function statusHtml(input: Workspace, generatedAt = new Date().toISOString()): string {
  const workspace = parseWorkspace(JSON.stringify(input))
  const status = overallStatus(workspace)
  const services = workspace.services.map((service) => `<li class="service" data-service-id="${escapeHtml(service.id)}"><div><h3>${escapeHtml(service.name)}</h3><p>${escapeHtml(service.description)}</p></div><span class="pill ${service.status}">${escapeHtml(service.status)}</span></li>`).join('')
  const incidents = [...workspace.incidents].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((incident) => `<article class="incident" data-incident-id="${escapeHtml(incident.id)}" data-service-id="${escapeHtml(incident.serviceId)}"><header><span class="pill ${incident.status}">${escapeHtml(incident.status)}</span><span class="severity">${escapeHtml(incident.severity.toUpperCase())}</span><time datetime="${escapeHtml(incident.createdAt)}">${escapeHtml(incident.createdAt)}</time></header><p>${escapeHtml(workspace.services.find(service => service.id === incident.serviceId)?.name ?? '')}</p><h3>${escapeHtml(incident.title)}</h3><p>${escapeHtml(incident.summary)}</p><ol>${incident.updates.map((update) => `<li data-update-id="${escapeHtml(update.id)}"><time datetime="${escapeHtml(update.createdAt)}">${escapeHtml(update.createdAt)}</time><strong>${escapeHtml(update.status)}</strong><p>${escapeHtml(update.message)}</p></li>`).join('')}</ol></article>`).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escapeHtml(workspace.title)} | Status</title><style>
:root{color-scheme:light;--paper:#f4f6fa;--surface:#fff;--ink:#101828;--muted:#475467;--blue:#1b4fd8;--line:#d0d5dd}*{box-sizing:border-box}h1,h2,h3,p{overflow-wrap:anywhere}.columns>*,.service>div{min-width:0}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1040px;margin:auto;padding:clamp(20px,5vw,64px) 20px}.eyebrow{color:var(--blue);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:.78rem}h1,h2{font-family:Georgia,"Times New Roman",serif;line-height:1.15}h1{font-size:clamp(2rem,5vw,3.5rem);margin:.3em 0}h2{font-size:1.8rem;margin:0 0 16px}.summary,.panel{background:var(--surface);border:1px solid var(--line);border-radius:4px;padding:24px}.summary{margin:28px 0 36px}.summary strong{font-size:1.2rem}.columns{display:grid;grid-template-columns:minmax(250px,.8fr) minmax(0,1.4fr);gap:24px}.service-list{list-style:none;margin:0;padding:0}.service{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:16px 0;border-top:1px solid var(--line)}h3{margin:0;font-size:1.08rem}.service p,.incident>p{margin:.35em 0 0;color:var(--muted);overflow-wrap:anywhere}.pill{display:inline-block;border-radius:4px;padding:4px 10px;background:#eaecf0;color:var(--ink);font-size:.78rem;font-weight:700;white-space:nowrap}.pill.operational,.pill.resolved{background:#ecfdf3;color:#067647}.pill.degraded,.pill.monitoring{background:#fffaeb;color:#93370d}.pill.outage,.pill.investigating{background:#fef3f2;color:#b42318}.incident{border-top:1px solid var(--line);padding:18px 0;min-width:0}.incident:first-child{border-top:0}.incident header{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px}.incident time,time{color:var(--muted);font-size:.82rem;overflow-wrap:anywhere}.severity{font-weight:700;font-size:.82rem}.incident ol{border-left:2px solid var(--line);list-style:none;margin:18px 0 0;padding:0 0 0 18px}.incident ol li{position:relative;margin:0 0 16px}.incident ol li:before{content:"";position:absolute;left:-24px;top:7px;width:9px;height:9px;border-radius:50%;background:var(--blue)}.incident ol p{margin:.25em 0 0;overflow-wrap:anywhere}footer{margin-top:32px;color:var(--muted);font-size:.9rem}@media(max-width:700px){.columns{grid-template-columns:1fr}main{padding:24px 16px}.summary,.panel{padding:18px}}
</style></head><body><main><p class="eyebrow">Service status</p><h1>${escapeHtml(workspace.title)}</h1><section class="summary" aria-label="Current overall status"><strong>${escapeHtml(status)}</strong><p>Static snapshot generated ${escapeHtml(generatedAt)}. This page does not poll services or update itself.</p></section><div class="columns"><section class="panel" aria-labelledby="services-heading"><h2 id="services-heading">Services</h2><ul class="service-list">${services || '<li>No services listed.</li>'}</ul></section><section class="panel" aria-labelledby="incidents-heading"><h2 id="incidents-heading">Incident timeline</h2>${incidents || '<p>No incidents recorded.</p>'}</section></div><footer>Published as a static snapshot. Check the source workspace for current information.</footer></main></body></html>`
}
