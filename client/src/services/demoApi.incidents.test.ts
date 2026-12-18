import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoApi, getDemoStorageState, resetDemoData, subscribeToDemoStorage } from './demoApi'

beforeEach(() => {
  localStorage.clear()
  resetDemoData()
})
afterEach(() => vi.restoreAllMocks())

async function openIncident(severity: 'p1' | 'p2' = 'p2') {
  const services = await demoApi.getServices()
  const service = services[0]
  const incident = await demoApi.createIncident({ title: 'Slow logins', severity, serviceId: service.id, summary: 'Logins are slow.' })
  return { service, incident }
}

describe('demoApi incident edits match the server', () => {
  it('renames, re-rates and records a status change on the timeline', async () => {
    const { incident } = await openIncident()
    const changed = await demoApi.updateIncident(incident.id, { title: 'Slow logins in the EU', status: 'identified' })
    expect(changed).toMatchObject({ title: 'Slow logins in the EU', status: 'identified' })
    expect(changed.updates?.[0]).toMatchObject({ status: 'identified', message: 'Status changed to identified.' })
  })

  it('restores the service on resolve and degrades it again on reopen', async () => {
    const { service, incident } = await openIncident()
    await demoApi.updateIncident(incident.id, { status: 'resolved' })
    expect((await demoApi.getServices()).find((s) => s.id === service.id)?.status).toBe('operational')
    const reopened = await demoApi.updateIncident(incident.id, { status: 'investigating' })
    expect(reopened.resolvedAt).toBeNull()
    expect((await demoApi.getServices()).find((s) => s.id === service.id)?.status).toBe('degraded')
  })

  it('applies a new severity to the service while the incident is open', async () => {
    const { service, incident } = await openIncident()
    await demoApi.updateIncident(incident.id, { severity: 'p1' })
    expect((await demoApi.getServices()).find((s) => s.id === service.id)?.status).toBe('outage')
  })

  it('rejects empty, unknown and invalid edits', async () => {
    const { incident } = await openIncident()
    await expect(demoApi.updateIncident(incident.id, {})).rejects.toThrow('Provide at least one field to change')
    await expect(demoApi.updateIncident(incident.id, { serviceId: 3 } as never)).rejects.toThrow('Unknown field')
    await expect(demoApi.updateIncident(incident.id, { severity: 'p9' as never })).rejects.toThrow('Invalid severity')
    await expect(demoApi.updateIncident(9999, { title: 'x' })).rejects.toThrow('Incident not found')
  })

  it('deletes an incident and restores the service when it was the last open one', async () => {
    const { service, incident } = await openIncident()
    expect(await demoApi.deleteIncident(incident.id)).toEqual({ id: incident.id })
    await expect(demoApi.getIncident(incident.id)).rejects.toThrow('Incident not found')
    expect((await demoApi.getServices()).find((s) => s.id === service.id)?.status).toBe('operational')
    await expect(demoApi.deleteIncident(incident.id)).rejects.toThrow('Incident not found')
  })
})

describe('demoApi storage failures', () => {
  it('reports a full browser store, keeps working in memory, and clears the report on the next good save', async () => {
    const heard = vi.fn()
    const stop = subscribeToDemoStorage(heard)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    const service = await demoApi.createService({ name: 'Kept in memory', description: 'Not saved to disk.' })
    expect(getDemoStorageState()).toBe('full')
    expect((await demoApi.getServices()).some((s) => s.id === service.id)).toBe(true)
    expect(heard).toHaveBeenCalled()

    setItem.mockRestore()
    await demoApi.createService({ name: 'Saved again', description: 'Storage works.' })
    expect(getDemoStorageState()).toBe('saved')
    stop()
  })

  it('tells a blocked store apart from a full one', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Access is denied.', 'SecurityError')
    })
    await demoApi.createService({ name: 'Blocked', description: 'Storage is off.' })
    expect(getDemoStorageState()).toBe('blocked')
  })
})
