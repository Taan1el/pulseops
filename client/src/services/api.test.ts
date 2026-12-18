import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorMessage, handleResponse, httpApi } from './api'

const problem = (status: number, body: unknown, statusText = '') =>
  new Response(JSON.stringify(body), { status, statusText, headers: { 'Content-Type': 'application/problem+json; charset=utf-8' } })

afterEach(() => vi.unstubAllGlobals())

describe('error messages from the server', () => {
  it('reads the detail of an application/problem+json body that has no legacy error field', async () => {
    const res = problem(412, { type: 'about:blank', title: 'Precondition Failed', status: 412, detail: 'This record changed since you loaded it. Reload it and try again.' })
    expect(await errorMessage(res)).toBe('This record changed since you loaded it. Reload it and try again.')
  })

  it('still reads the older error field', async () => {
    expect(await errorMessage(problem(400, { success: false, error: 'Name and description are required' }))).toBe('Name and description are required')
  })

  it('prefers detail when both are present, then title, then the status line', async () => {
    expect(await errorMessage(problem(429, { title: 'Too Many Requests', detail: 'Too many requests. Try again in 12 seconds.', error: 'x' }))).toBe('Too many requests. Try again in 12 seconds.')
    expect(await errorMessage(problem(503, { title: 'Service Unavailable' }))).toBe('Service Unavailable')
    expect(await errorMessage(new Response('<html>bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }))).toBe('HTTP 502: Bad Gateway')
  })

  it('makes handleResponse throw that message', async () => {
    await expect(handleResponse(problem(404, { detail: 'Incident not found', title: 'Not Found', status: 404 }))).rejects.toThrow('Incident not found')
  })
})

describe('incident edit calls', () => {
  function stubFetch(response: () => Response) {
    const fetchMock = vi.fn(async () => response())
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }
  const ok = (data: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json', ...headers } })

  it('sends PATCH with a JSON body and the If-Match header when one is given', async () => {
    const fetchMock = stubFetch(() => ok({ id: 7 }))
    await httpApi.updateIncident(7, { title: 'Renamed', status: 'monitoring' }, { ifMatch: '"abc"' })
    expect(fetchMock).toHaveBeenCalledWith('/api/incidents/7', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"abc"' },
      body: JSON.stringify({ title: 'Renamed', status: 'monitoring' }),
    })
  })

  it('leaves If-Match out when none is given', async () => {
    const fetchMock = stubFetch(() => ok({ id: 7 }))
    await httpApi.updateIncident(7, { severity: 'p1' })
    expect((fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers).toEqual({ 'Content-Type': 'application/json' })
  })

  it('sends DELETE and returns the removed id', async () => {
    const fetchMock = stubFetch(() => ok({ id: 7 }))
    expect(await httpApi.deleteIncident(7, { ifMatch: '"abc"' })).toEqual({ id: 7 })
    expect(fetchMock).toHaveBeenCalledWith('/api/incidents/7', { method: 'DELETE', headers: { 'If-Match': '"abc"' } })
  })

  it('returns the ETag with the incident so it can be passed back', async () => {
    stubFetch(() => ok({ id: 7, title: 'T' }, { ETag: '"v1"' }))
    expect(await httpApi.getIncidentVersion(7)).toEqual({ incident: { id: 7, title: 'T' }, etag: '"v1"' })
  })

  it('surfaces a stale edit as a readable error', async () => {
    stubFetch(() => problem(412, { title: 'Precondition Failed', status: 412, detail: 'This record changed since you loaded it. Reload it and try again.' }))
    await expect(httpApi.updateIncident(7, { title: 'x' }, { ifMatch: '"old"' })).rejects.toThrow('This record changed since you loaded it.')
  })
})
