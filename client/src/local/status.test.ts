import { describe, expect, it } from 'vitest'
import fixture from './fixtures/status-workspace.json'
import { importStatus } from './importStatus.js'
import { emptyWorkspace, overallStatus, parseWorkspace, statusHtml, type Workspace } from './status.js'

const source = JSON.stringify(fixture)
const parsedFixture = (): Workspace => parseWorkspace(source)
const validService = { id: 's1', name: 'API', description: 'API service', status: 'operational' }
const validIncident = {
  id: 'i1', serviceId: 's1', title: 'Issue', summary: 'Summary', severity: 'p2', status: 'investigating',
  createdAt: '2026-11-16T08:00:00.000Z', updatedAt: '2026-11-16T08:00:00.000Z', updates: [],
}
const workspace = (services: unknown[] = [validService], incidents: unknown[] = []) => JSON.stringify({ version: 1, title: 'Status', services, incidents })

describe('local status workspace', () => {
  it('creates an empty workspace with the standard title', () => {
    expect(emptyWorkspace()).toEqual({ version: 1, title: 'Our service status', services: [], incidents: [] })
  })

  it('imports a small file and includes its filename in parse errors', async () => {
    const asFile = (name: string, content: string): File => ({ name, size: new TextEncoder().encode(content).length, text: () => Promise.resolve(content) }) as File
    const good = asFile('status.json', source)
    await expect(importStatus(good)).resolves.toMatchObject({ title: 'Northstar status' })
    const bad = asFile('broken-backup.json', 'not json')
    await expect(importStatus(bad)).rejects.toThrow('broken-backup.json: Workspace file must contain valid JSON')
  })

  it('parses valid data, strips unknown fields, and keeps update history', () => {
    const result = parseWorkspace(JSON.stringify({ ...fixture, extra: 'removed', services: [{ ...fixture.services[0], unknown: true }] }))
    expect(result).not.toHaveProperty('extra')
    expect(result.services[0]).not.toHaveProperty('unknown')
    expect(result.incidents[0].updates).toHaveLength(2)
  })

  it('rejects invalid JSON, versions, required text and status values', () => {
    expect(() => parseWorkspace('{')).toThrow('valid JSON')
    expect(() => parseWorkspace('{"version":2,"title":"x","services":[],"incidents":[]}')).toThrow('version must be 1')
    expect(() => parseWorkspace(workspace([{ ...validService, name: ' ' }]))).toThrow('name must be non-empty text')
    expect(() => parseWorkspace(workspace([{ ...validService, status: 'unknown' }]))).toThrow('status has an invalid value')
  })

  it('rejects duplicate IDs across services, incidents and updates', () => {
    expect(() => parseWorkspace(workspace([validService, { ...validService, id: 's1' }]))).toThrow('duplicates')
    expect(() => parseWorkspace(workspace([validService], [{ ...validIncident, updates: [{ id: 'i1', status: 'monitoring', message: 'x', createdAt: validIncident.createdAt }] }]))).toThrow('duplicates')
  })

  it('checks service references, timestamps and impossible calendar dates', () => {
    expect(() => parseWorkspace(workspace([validService], [{ ...validIncident, serviceId: 'missing' }]))).toThrow('does not reference a service')
    expect(() => parseWorkspace(workspace([validService], [{ ...validIncident, createdAt: '2026-02-30T08:00:00.000Z' }]))).toThrow('valid date')
    expect(() => parseWorkspace(workspace([validService], [{ ...validIncident, updatedAt: '2026-11-16T08:00:00Z' }]))).toThrow('canonical ISO timestamp')
  })

  it('enforces file, collection, string and update count limits', () => {
    expect(() => parseWorkspace(' '.repeat(4 * 1024 * 1024 + 1))).toThrow('4 MiB')
    expect(() => parseWorkspace(workspace(Array.from({ length: 101 }, (_, index) => ({ ...validService, id: `s${index}` }))))).toThrow('100 services')
    expect(() => parseWorkspace(workspace([validService], Array.from({ length: 1001 }, (_, index) => ({ ...validIncident, id: `i${index}` }))))).toThrow('1000 incidents')
    expect(() => parseWorkspace(workspace([validService], [{ ...validIncident, updates: Array.from({ length: 101 }, (_, index) => ({ id: `u${index}`, status: 'monitoring', message: 'x', createdAt: validIncident.createdAt })) }]))).toThrow('100 updates')
    const many = Array.from({ length: 101 }, (_, index) => ({ ...validIncident, id: `i${index}`, updates: Array.from({ length: 100 }, (__, updateIndex) => ({ id: `u${index}-${updateIndex}`, status: 'monitoring', message: 'x', createdAt: validIncident.createdAt })) }))
    expect(() => parseWorkspace(workspace([validService], many))).toThrow('10000 updates')
    expect(() => parseWorkspace(workspace([{ ...validService, name: 'x'.repeat(101) }]))).toThrow('at most 100 characters')
  })

  it('derives overall status from services and unresolved incidents', () => {
    expect(overallStatus(parsedFixture())).toBe('Degraded')
    expect(overallStatus(parseWorkspace(workspace([validService], [validIncident])))).toBe('Degraded')
    expect(overallStatus(parseWorkspace(workspace([validService], [{ ...validIncident, severity: 'p1' }])))).toBe('Outage')
    expect(overallStatus(parseWorkspace(workspace([validService], [{ ...validIncident, status: 'resolved' }])))).toBe('Operational')
  })

  it('exports a deterministic standalone snapshot with escaped text and no scripts or external URLs', () => {
    const malicious = parseWorkspace(workspace(
      [{ ...validService, name: '<img src=x onerror="alert(1)">', description: ']]><script>bad()</script>&' }],
      [{ ...validIncident, id: 'id" onmouseover="bad', title: '</title><script>bad()</script>', summary: '<b>raw</b>', updates: [{ id: 'up\' onclick=bad', status: 'investigating', message: '</p><img src=x>', createdAt: validIncident.createdAt }] }],
    ))
    const html = statusHtml(malicious, '2026-11-16T12:00:00.000Z')
    expect(html).toContain('<html lang="en">')
    expect(html).toContain("default-src 'none'")
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
    expect(html).toContain('This page does not poll services or update itself.')
    expect(html).not.toMatch(/<script|<img|fetch\s*\(|https?:\/\//i)
    expect(statusHtml(parsedFixture(), '2026-11-16T12:00:00.000Z')).toBe(statusHtml(parsedFixture(), '2026-11-16T12:00:00.000Z'))
  })
})


describe('snapshot integrity', () => {
 it('reports no configured services instead of claiming healthy monitoring', () => { expect(overallStatus(emptyWorkspace())).toBe('No services configured') })
 it('rejects reversed incident dates and out-of-order updates', () => {
  expect(() => parseWorkspace(workspace([validService], [{...validIncident, updatedAt:'2020-01-01T00:00:00.000Z'}]))).toThrow('precedes')
  expect(() => parseWorkspace(workspace([validService], [{...validIncident, updates:[{id:'u0',status:'investigating',message:'Synthetic',createdAt:'2020-01-01T00:00:00.000Z'}]}]))).toThrow('chronological')
 })
 it('rejects control characters in text and identifiers', () => {
  expect(() => parseWorkspace(workspace([{...validService,name:'bad\u0000name'}]))).toThrow('control')
  expect(() => parseWorkspace(workspace([{...validService,id:'bad\nID'}]))).toThrow('control')
 })
})
