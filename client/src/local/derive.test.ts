import { describe, expect, it } from 'vitest'
import fixture from './fixtures/status-workspace.json'
import {
  computeHistory,
  describeHistory,
  latestUpdate,
  openIncidents,
  recentlyResolved,
  resolvedAt,
  statusSentence,
  summarizeHistory,
} from './derive'
import { emptyWorkspace, parseWorkspace, type LocalIncident, type Workspace } from './status'

const NOW = new Date('2026-11-17T12:00:00.000Z')
const base = (): Workspace => parseWorkspace(JSON.stringify(fixture))
const incident = (overrides: Partial<LocalIncident>): LocalIncident => ({
  id: 'i', serviceId: 'svc-api', title: 'T', summary: 'S', severity: 'p3', status: 'investigating',
  createdAt: '2026-11-17T01:00:00.000Z', updatedAt: '2026-11-17T01:00:00.000Z', updates: [], ...overrides,
})
const only = (incidents: LocalIncident[]): Workspace => ({ ...base(), incidents })
const cellsFor = (workspace: Workspace, id = 'svc-api') => computeHistory(workspace, NOW).get(id)!

describe('history computation', () => {
  it('gives every service exactly 90 UTC days, oldest first, ending today', () => {
    const history = computeHistory(base(), NOW)
    expect([...history.keys()]).toEqual(['svc-api', 'svc-web', 'svc-pay'])
    const cells = history.get('svc-web')!
    expect(cells).toHaveLength(90)
    expect(cells[0].date).toBe('2026-08-20')
    expect(cells[89].date).toBe('2026-11-17')
  })

  it('marks days from incidents only, not from the manual service status', () => {
    const cells = cellsFor(only([]))
    expect(cells.every((cell) => cell.state === 'operational' && cell.incidents === 0)).toBe(true)
  })

  it('colors an open incident from its start day through today', () => {
    const cells = cellsFor(only([incident({ createdAt: '2026-11-15T23:30:00.000Z', updatedAt: '2026-11-15T23:30:00.000Z' })]))
    expect(cells.filter((cell) => cell.state === 'degraded').map((cell) => cell.date)).toEqual(['2026-11-15', '2026-11-16', '2026-11-17'])
  })

  it('spans the days a resolved incident covered and no more', () => {
    const cells = cellsFor(base(), 'svc-pay')
    expect(cells.filter((cell) => cell.state !== 'operational').map((cell) => [cell.date, cell.state])).toEqual([
      ['2026-10-02', 'outage'],
      ['2026-10-03', 'outage'],
    ])
  })

  it('lets an outage win over a degraded incident on the same day', () => {
    const cells = cellsFor(only([
      incident({ id: 'a', severity: 'p3', createdAt: '2026-11-10T01:00:00.000Z', updatedAt: '2026-11-10T01:00:00.000Z', status: 'resolved' }),
      incident({ id: 'b', severity: 'p1', createdAt: '2026-11-10T05:00:00.000Z', updatedAt: '2026-11-10T06:00:00.000Z', status: 'resolved' }),
    ]))
    const day = cells.find((cell) => cell.date === '2026-11-10')!
    expect(day).toMatchObject({ state: 'outage', incidents: 2 })
  })

  it('ignores incidents older than the window and clips ones that started before it', () => {
    const cells = cellsFor(only([
      incident({ id: 'old', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-02T00:00:00.000Z', status: 'resolved' }),
      incident({ id: 'long', severity: 'p1', createdAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-08-21T12:00:00.000Z', status: 'resolved' }),
    ]))
    expect(cells.filter((cell) => cell.state !== 'operational').map((cell) => cell.date)).toEqual(['2026-08-20', '2026-08-21'])
  })

  it('uses UTC days, so the cell for a given instant does not depend on the viewer', () => {
    const cells = cellsFor(only([incident({ createdAt: '2026-11-16T23:59:59.000Z', updatedAt: '2026-11-17T00:00:00.000Z', status: 'resolved' })]))
    expect(cells.filter((cell) => cell.state !== 'operational').map((cell) => cell.date)).toEqual(['2026-11-16', '2026-11-17'])
  })

  it('moves the window with the clock', () => {
    const later = computeHistory(base(), new Date('2026-11-19T00:00:00.000Z')).get('svc-api')!
    expect(later[0].date).toBe('2026-08-22')
    expect(later[89].date).toBe('2026-11-19')
  })

  it('summarizes and describes a strip in words', () => {
    const cells = cellsFor(base(), 'svc-pay')
    expect(summarizeHistory(cells)).toEqual({ degradedDays: 0, outageDays: 2, incidentDays: 2 })
    expect(describeHistory(cells)).toBe('Last 90 days: 88 days without an incident, 0 days degraded, 2 days with an outage.')
    expect(describeHistory(cellsFor(only([]), 'svc-web').slice(0, 1))).toContain('1 day without an incident, 0 days degraded')
  })
})

describe('incident helpers', () => {
  const workspace = base()
  const byId = (id: string) => workspace.incidents.find((item) => item.id === id)!

  it('finds when an incident was resolved from its resolving update', () => {
    expect(resolvedAt(byId('inc-login'))).toBe('2026-11-10T10:30:00.000Z')
    expect(resolvedAt(byId('inc-latency'))).toBeNull()
  })

  it('falls back to the last change for a resolved incident with no resolving update', () => {
    expect(resolvedAt(incident({ status: 'resolved', updatedAt: '2026-11-17T03:00:00.000Z' }))).toBe('2026-11-17T03:00:00.000Z')
  })

  it('returns the latest update, or the summary of an incident with none', () => {
    expect(latestUpdate(byId('inc-latency'))).toMatchObject({ status: 'monitoring', message: 'Latency has started to return to normal.', fromSummary: false })
    expect(latestUpdate(incident({ summary: 'Declared text' }))).toMatchObject({ message: 'Declared text', fromSummary: true })
  })

  it('lists open incidents by severity then recency', () => {
    const list = openIncidents(only([
      incident({ id: 'a', severity: 'p3', createdAt: '2026-11-17T02:00:00.000Z', updatedAt: '2026-11-17T02:00:00.000Z' }),
      incident({ id: 'b', severity: 'p1', createdAt: '2026-11-16T02:00:00.000Z', updatedAt: '2026-11-16T02:00:00.000Z' }),
      incident({ id: 'c', severity: 'p3', createdAt: '2026-11-17T04:00:00.000Z', updatedAt: '2026-11-17T04:00:00.000Z' }),
    ]))
    expect(list.map((item) => item.id)).toEqual(['b', 'c', 'a'])
  })

  it('keeps resolved incidents for 14 days from the resolution time', () => {
    const edge = (iso: string) => incident({ id: iso, status: 'resolved', createdAt: '2026-10-01T00:00:00.000Z', updatedAt: iso })
    const list = recentlyResolved(only([
      edge('2026-11-03T12:00:00.000Z'),
      edge('2026-11-03T11:59:59.999Z'),
      edge('2026-11-16T00:00:00.000Z'),
    ]), NOW)
    expect(list.map((item) => item.id)).toEqual(['2026-11-16T00:00:00.000Z', '2026-11-03T12:00:00.000Z'])
    expect(recentlyResolved(base(), NOW).map((item) => item.id)).toEqual(['inc-login'])
  })
})

describe('status sentence', () => {
  it('says so when there are no services', () => {
    expect(statusSentence(emptyWorkspace())).toEqual({ text: 'No services listed yet', tone: 'unknown' })
  })

  it('uses the open incident headline, and counts the others', () => {
    expect(statusSentence(base())).toEqual({ text: 'Elevated response times', tone: 'warn' })
    const two = only([
      incident({ id: 'a', title: 'Database down', severity: 'p1' }),
      incident({ id: 'b', title: 'Slow page', severity: 'p3' }),
    ])
    expect(statusSentence(two)).toEqual({ text: 'Database down and 1 other open incident', tone: 'bad' })
  })

  it('reports all clear only when every service is operational and nothing is open', () => {
    const clear = { ...base(), incidents: [], services: base().services.map((service) => ({ ...service, status: 'operational' as const })) }
    expect(statusSentence(clear)).toEqual({ text: 'All systems operational', tone: 'ok' })
    const mixed = { ...clear, services: clear.services.map((service, index) => (index === 0 ? { ...service, status: 'outage' as const } : service)) }
    expect(statusSentence(mixed)).toEqual({ text: '1 service not fully operational', tone: 'bad' })
  })
})
