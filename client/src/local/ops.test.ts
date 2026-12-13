import { describe, expect, it } from 'vitest'
import fixture from './fixtures/status-workspace.json'
import {
  EditError,
  addService,
  declareIncident,
  deleteIncident,
  deleteService,
  editIncident,
  postUpdate,
  serviceImpact,
  setTitle,
  updateService,
  type Context,
} from './ops'
import { LIMITS, emptyWorkspace, parseWorkspace, type Workspace } from './status'

const NOW = new Date('2026-11-17T12:00:00.000Z')
const context = (now = NOW): Context => {
  let n = 0
  return { now, newId: () => `id-${++n}` }
}
const base = (): Workspace => parseWorkspace(JSON.stringify(fixture))
const service = { name: 'Search', description: 'Site search', status: 'operational' as const }
const incident = { serviceId: 'svc-web', title: 'Slow pages', summary: 'Pages load slowly.', severity: 'p3' as const }

describe('service edits', () => {
  it('adds a service with a generated id and trimmed text', () => {
    const next = addService(emptyWorkspace(), { ...service, name: '  Search  ' }, context())
    expect(next.services).toEqual([{ id: 'id-1', name: 'Search', description: 'Site search', status: 'operational' }])
  })

  it('does not change the workspace it was given', () => {
    const before = base()
    const snapshot = JSON.stringify(before)
    addService(before, service, context())
    deleteService(before, 'svc-api')
    expect(JSON.stringify(before)).toBe(snapshot)
  })

  it('rejects empty, oversized and duplicate names with a readable message', () => {
    expect(() => addService(base(), { ...service, name: '   ' }, context())).toThrow('Name is required.')
    expect(() => addService(base(), { ...service, description: '' }, context())).toThrow('Description is required.')
    expect(() => addService(base(), { ...service, name: 'x'.repeat(LIMITS.serviceName + 1) }, context())).toThrow(`at most ${LIMITS.serviceName}`)
    expect(() => addService(base(), { ...service, name: 'public api' }, context())).toThrow('already exists')
    expect(() => addService(base(), { ...service, name: 'x' }, context())).not.toThrow()
  })

  it('refuses a service past the limit', () => {
    let workspace = emptyWorkspace()
    const ctx = context()
    for (let i = 0; i < LIMITS.services; i += 1) workspace = addService(workspace, { ...service, name: `S${i}` }, ctx)
    expect(() => addService(workspace, { ...service, name: 'One more' }, ctx)).toThrow(EditError)
  })

  it('renames and updates a service in place, allowing its own name', () => {
    const next = updateService(base(), 'svc-web', { name: 'Web app', description: 'New text', status: 'maintenance' })
    expect(next.services.find((item) => item.id === 'svc-web')).toEqual({ id: 'svc-web', name: 'Web app', description: 'New text', status: 'maintenance' })
    expect(() => updateService(base(), 'svc-web', { ...service, name: 'Payments' })).toThrow('already exists')
    expect(() => updateService(base(), 'gone', service)).toThrow('no longer exists')
  })

  it('reports and removes the incidents of a deleted service', () => {
    const workspace = base()
    const impact = serviceImpact(workspace, 'svc-pay')
    expect(impact.incidents).toBeGreaterThan(0)
    const next = deleteService(workspace, 'svc-pay')
    expect(next.services.map((item) => item.id)).toEqual(['svc-api', 'svc-web'])
    expect(next.incidents.some((item) => item.serviceId === 'svc-pay')).toBe(false)
    expect(next.incidents).toHaveLength(workspace.incidents.length - impact.incidents)
    expect(serviceImpact(workspace, 'svc-web').updates).toBe(2)
  })
})

describe('incident edits', () => {
  it('declares an incident that starts investigating at the current time', () => {
    const next = declareIncident(base(), incident, context())
    const added = next.incidents.at(-1)!
    expect(added).toMatchObject({ id: 'id-1', status: 'investigating', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), updates: [] })
  })

  it('accepts an earlier start time and rejects a future or invalid one', () => {
    const earlier = new Date('2026-11-16T09:30:00.000Z')
    expect(declareIncident(base(), { ...incident, startedAt: earlier }, context()).incidents.at(-1)!.createdAt).toBe(earlier.toISOString())
    expect(() => declareIncident(base(), { ...incident, startedAt: new Date('2026-11-18T00:00:00.000Z') }, context())).toThrow('cannot be in the future')
    expect(() => declareIncident(base(), { ...incident, startedAt: new Date('nope') }, context())).toThrow('not a valid date')
  })

  it('needs an existing service, a title and a summary', () => {
    expect(() => declareIncident(base(), { ...incident, serviceId: 'gone' }, context())).toThrow('no longer exists')
    expect(() => declareIncident(base(), { ...incident, title: ' ' }, context())).toThrow('Title is required.')
    expect(() => declareIncident(base(), { ...incident, summary: '' }, context())).toThrow('Summary is required.')
  })

  it('edits descriptive fields without touching status or the timeline', () => {
    const before = base().incidents.find((item) => item.id === 'inc-latency')!
    const next = editIncident(base(), 'inc-latency', { ...incident, serviceId: 'svc-pay', title: 'Renamed' })
    const after = next.incidents.find((item) => item.id === 'inc-latency')!
    expect(after).toMatchObject({ title: 'Renamed', serviceId: 'svc-pay', status: before.status, updates: before.updates, createdAt: before.createdAt })
    expect(() => editIncident(base(), 'gone', incident)).toThrow('no longer exists')
  })

  it('posts an update that carries the status change and moves updatedAt', () => {
    const next = postUpdate(base(), 'inc-latency', { status: 'identified', message: 'Found a slow query.' }, context())
    const after = next.incidents.find((item) => item.id === 'inc-latency')!
    expect(after.status).toBe('identified')
    expect(after.updatedAt).toBe(NOW.toISOString())
    expect(after.updates.at(-1)).toEqual({ id: 'id-1', status: 'identified', message: 'Found a slow query.', createdAt: NOW.toISOString() })
    expect(after.updates).toHaveLength(3)
  })

  it('resolves by posting a resolved update', () => {
    const next = postUpdate(base(), 'inc-latency', { status: 'resolved', message: 'Back to normal.' }, context())
    expect(next.incidents.find((item) => item.id === 'inc-latency')!.status).toBe('resolved')
  })

  it('never stamps an update earlier than the incident already records', () => {
    const early = context(new Date('2026-11-01T00:00:00.000Z'))
    const after = postUpdate(base(), 'inc-latency', { status: 'monitoring', message: 'Still watching.' }, early).incidents.find((item) => item.id === 'inc-latency')!
    expect(after.updatedAt).toBe('2026-11-16T08:15:00.000Z')
    expect(after.updates.at(-1)!.createdAt).toBe('2026-11-16T08:15:00.000Z')
  })

  it('requires a message and enforces the per-incident limit', () => {
    expect(() => postUpdate(base(), 'inc-latency', { status: 'identified', message: '  ' }, context())).toThrow('Message is required.')
    const ctx = context()
    let workspace = declareIncident(emptyWorkspaceWithService(), incident, ctx)
    const id = workspace.incidents[0].id
    for (let i = 0; i < LIMITS.updatesPerIncident; i += 1) workspace = postUpdate(workspace, id, { status: 'identified', message: `u${i}` }, ctx)
    expect(() => postUpdate(workspace, id, { status: 'identified', message: 'one more' }, ctx)).toThrow(`at most ${LIMITS.updatesPerIncident}`)
  })

  it('deletes one incident and rejects an unknown id', () => {
    const next = deleteIncident(base(), 'inc-latency')
    expect(next.incidents.map((item) => item.id)).not.toContain('inc-latency')
    expect(next.incidents).toHaveLength(base().incidents.length - 1)
    expect(() => deleteIncident(base(), 'gone')).toThrow(EditError)
  })
})

describe('page title', () => {
  it('trims and validates', () => {
    expect(setTitle(base(), '  New name ').title).toBe('New name')
    expect(() => setTitle(base(), ' ')).toThrow('Page title is required.')
    expect(() => setTitle(base(), 'x'.repeat(LIMITS.title + 1))).toThrow(`at most ${LIMITS.title}`)
  })
})

function emptyWorkspaceWithService(): Workspace {
  return addService(emptyWorkspace(), { ...service, name: 'Web app' }, { now: NOW, newId: () => 'svc-web' })
}
