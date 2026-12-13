// Everything shown on the page and in the exports is derived from the
// workspace here, so the editor and status.html always agree.

import type { LocalIncident, LocalIncidentSeverity, LocalIncidentStatus, LocalService, Workspace } from './status'

export const HISTORY_DAYS = 90
export const RESOLVED_WINDOW_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000

export type DayState = 'operational' | 'degraded' | 'outage'

export interface HistoryDay {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string
  state: DayState
  /** Incidents that overlapped this day. */
  incidents: number
}

export interface LatestUpdate {
  status: LocalIncidentStatus
  message: string
  createdAt: string
  /** True when the incident has no timeline update yet and the summary is shown instead. */
  fromSummary: boolean
}

export type Tone = 'ok' | 'warn' | 'bad' | 'unknown'

const toMs = (value: Date | string): number => (value instanceof Date ? value.getTime() : Date.parse(value))

export function isOpen(incident: LocalIncident): boolean {
  return incident.status !== 'resolved'
}

/** When a resolved incident was resolved: its last "resolved" update, or its last change. */
export function resolvedAt(incident: LocalIncident): string | null {
  if (incident.status !== 'resolved') return null
  for (let index = incident.updates.length - 1; index >= 0; index -= 1) {
    if (incident.updates[index].status === 'resolved') return incident.updates[index].createdAt
  }
  return incident.updatedAt
}

export function latestUpdate(incident: LocalIncident): LatestUpdate {
  const last = incident.updates[incident.updates.length - 1]
  if (last) return { status: last.status, message: last.message, createdAt: last.createdAt, fromSummary: false }
  return { status: incident.status, message: incident.summary, createdAt: incident.createdAt, fromSummary: true }
}

export function dayImpact(severity: LocalIncidentSeverity): DayState {
  return severity === 'p1' ? 'outage' : 'degraded'
}

/** Open incidents, most severe first, then newest first. */
export function openIncidents(workspace: Workspace): LocalIncident[] {
  return workspace.incidents
    .filter(isOpen)
    .sort((a, b) => a.severity.localeCompare(b.severity) || b.createdAt.localeCompare(a.createdAt))
}

/** Incidents resolved within the last `days` days, most recently resolved first. */
export function recentlyResolved(workspace: Workspace, now: Date | string, days = RESOLVED_WINDOW_DAYS): LocalIncident[] {
  const cutoff = toMs(now) - days * DAY_MS
  return workspace.incidents
    .filter((incident) => {
      const at = resolvedAt(incident)
      return at !== null && Date.parse(at) >= cutoff
    })
    .sort((a, b) => (resolvedAt(b) ?? '').localeCompare(resolvedAt(a) ?? ''))
}

/**
 * One cell per UTC day for the last `days` days, oldest first, ending today.
 * A day is an outage if a P1 incident was open at any point in it, degraded if
 * any other incident was, and operational otherwise. Open incidents run until now.
 */
export function computeHistory(workspace: Workspace, now: Date | string, days = HISTORY_DAYS): Map<string, HistoryDay[]> {
  const nowMs = toMs(now)
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS
  const first = today - (days - 1) * DAY_MS
  const result = new Map<string, HistoryDay[]>()
  for (const service of workspace.services) {
    result.set(service.id, Array.from({ length: days }, (_, index): HistoryDay => ({
      date: new Date(first + index * DAY_MS).toISOString().slice(0, 10),
      state: 'operational',
      incidents: 0,
    })))
  }
  for (const incident of workspace.incidents) {
    const cells = result.get(incident.serviceId)
    if (!cells) continue
    const start = Date.parse(incident.createdAt)
    const resolved = resolvedAt(incident)
    const end = Math.max(start, Math.min(resolved ? Date.parse(resolved) : nowMs, nowMs))
    const from = Math.max(0, Math.floor((start - first) / DAY_MS))
    const to = Math.min(days - 1, Math.floor((end - first) / DAY_MS))
    const impact = dayImpact(incident.severity)
    for (let index = from; index <= to; index += 1) {
      const cell = cells[index]
      cell.incidents += 1
      if (impact === 'outage' || cell.state === 'operational') cell.state = impact
    }
  }
  return result
}

export interface HistorySummary {
  degradedDays: number
  outageDays: number
  incidentDays: number
}

export function summarizeHistory(cells: HistoryDay[]): HistorySummary {
  const degradedDays = cells.filter((cell) => cell.state === 'degraded').length
  const outageDays = cells.filter((cell) => cell.state === 'outage').length
  return { degradedDays, outageDays, incidentDays: degradedDays + outageDays }
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** Text alternative for a history strip. */
export function describeHistory(cells: HistoryDay[]): string {
  const { degradedDays, outageDays } = summarizeHistory(cells)
  const quiet = cells.length - degradedDays - outageDays
  return `Last ${cells.length} days: ${pluralize(quiet, 'day')} without an incident, ${pluralize(degradedDays, 'day')} degraded, ${pluralize(outageDays, 'day')} with an outage.`
}

export interface StatusSentence {
  text: string
  tone: Tone
}

/** The single headline: the open incident headline, or the state of the services. */
export function statusSentence(workspace: Workspace): StatusSentence {
  if (workspace.services.length === 0) return { text: 'No services listed yet', tone: 'unknown' }
  const open = openIncidents(workspace)
  const outage = workspace.services.some((service) => service.status === 'outage')
  if (open.length > 0) {
    const [lead] = open
    const more = open.length - 1
    return {
      text: more > 0 ? `${lead.title} and ${pluralize(more, 'other open incident')}` : lead.title,
      tone: lead.severity === 'p1' || outage ? 'bad' : 'warn',
    }
  }
  const notOperational = workspace.services.filter((service) => service.status !== 'operational')
  if (notOperational.length === 0) return { text: 'All systems operational', tone: 'ok' }
  const tone: Tone = outage ? 'bad' : notOperational.some((service) => service.status === 'degraded') ? 'warn' : 'unknown'
  return { text: `${pluralize(notOperational.length, 'service')} not fully operational`, tone }
}

export const SERVICE_STATUS_LABEL: Record<LocalService['status'], string> = {
  operational: 'Operational',
  degraded: 'Degraded',
  outage: 'Outage',
  maintenance: 'Maintenance',
}

export const INCIDENT_STATUS_LABEL: Record<LocalIncidentStatus, string> = {
  investigating: 'Investigating',
  identified: 'Identified',
  monitoring: 'Monitoring',
  resolved: 'Resolved',
}

export const SEVERITY_LABEL: Record<LocalIncidentSeverity, string> = {
  p1: 'P1 Critical outage',
  p2: 'P2 Major impairment',
  p3: 'P3 Minor disruption',
  p4: 'P4 Low impact',
}
