import { describe, expect, it } from 'vitest'
import fixture from './fixtures/status-workspace.json'
import { importStatus } from './importStatus'
import { MAX_FILE_BYTES, countUpdates, emptyWorkspace, exportJson, parseWorkspace, validateWorkspace, type Workspace } from './status'

const source = JSON.stringify(fixture)
const clone = () => JSON.parse(source) as Record<string, any>
const asFile = (name: string, content: string): File =>
  ({ name, size: new TextEncoder().encode(content).length, text: () => Promise.resolve(content) }) as File

describe('status.json parsing', () => {
  it('accepts the fixture and counts what it holds', () => {
    const workspace = parseWorkspace(source)
    expect(workspace.services).toHaveLength(3)
    expect(workspace.incidents).toHaveLength(4)
    expect(countUpdates(workspace)).toBe(7)
  })

  it('creates an empty workspace that is itself valid', () => {
    expect(validateWorkspace(emptyWorkspace())).toEqual(emptyWorkspace())
  })

  it('drops unknown fields instead of keeping them', () => {
    const data = clone()
    data.extra = 'removed'
    data.services[0].unknown = true
    const result = parseWorkspace(JSON.stringify(data))
    expect(result).not.toHaveProperty('extra')
    expect(result.services[0]).not.toHaveProperty('unknown')
  })

  it.each([
    ['not json', 'the file is not valid JSON'],
    ['[]', 'status.json must be an object'],
  ])('rejects %s', (input, message) => {
    expect(() => parseWorkspace(input)).toThrow(message)
  })

  it.each([
    ['wrong schema', (d: any) => { d.schema = 'other' }, 'schema must be "pulseops.status"'],
    ['unsupported version', (d: any) => { d.version = 2 }, 'version must be 1'],
    ['blank title', (d: any) => { d.title = '   ' }, 'title must be non-empty text'],
    ['long service name', (d: any) => { d.services[1].name = 'x'.repeat(101) }, 'services[1].name must be at most 100 characters'],
    ['bad service status', (d: any) => { d.services[0].status = 'broken' }, 'services[0].status must be one of operational, degraded, outage, maintenance'],
    ['bad severity', (d: any) => { d.incidents[0].severity = 'p9' }, 'incidents[0].severity must be one of p1, p2, p3, p4'],
    ['unknown service', (d: any) => { d.incidents[1].serviceId = 'nope' }, 'incidents[1].serviceId "nope" does not match any service id'],
    ['duplicate id', (d: any) => { d.services[1].id = 'svc-api' }, 'services[1].id duplicates the id "svc-api"'],
    ['duplicate update id', (d: any) => { d.incidents[1].updates[1].id = 'upd-login-1' }, 'duplicates the id "upd-login-1"'],
    ['impossible date', (d: any) => { d.incidents[0].createdAt = '2026-02-31T08:00:00.000Z' }, 'incidents[0].createdAt must be a real calendar date'],
    ['loose timestamp', (d: any) => { d.incidents[0].createdAt = '2026-11-16' }, 'incidents[0].createdAt must be a UTC timestamp'],
    ['updated before created', (d: any) => { d.incidents[0].updatedAt = '2026-01-01T00:00:00.000Z' }, 'incidents[0].updatedAt must not be earlier than createdAt'],
    ['update out of order', (d: any) => { d.incidents[1].updates[0].createdAt = '2026-11-10T08:00:00.000Z' }, 'incidents[1].updates[0].createdAt must fall between'],
    ['control character', (d: any) => { d.services[0].name = 'bad\u0000name' }, 'services[0].name contains control characters'],
    ['generatedAt', (d: any) => { d.generatedAt = 'yesterday' }, 'generatedAt must be a UTC timestamp'],
  ])('rejects %s with the path and the expected value', (_name, change, message) => {
    const data = clone()
    change(data)
    expect(() => parseWorkspace(JSON.stringify(data))).toThrow(message)
  })

  it('enforces size and count limits', () => {
    const many = clone()
    many.services = Array.from({ length: 101 }, (_, index) => ({ id: `s${index}`, name: 'A', description: 'B', status: 'operational' }))
    many.incidents = []
    expect(() => parseWorkspace(JSON.stringify(many))).toThrow('services must be an array with at most 100 services')
    expect(() => parseWorkspace(' '.repeat(MAX_FILE_BYTES + 1))).toThrow('4 MiB')
  })
})

describe('status.json export and import', () => {
  it('writes a versioned file with the time it was generated', () => {
    const text = exportJson(parseWorkspace(source), '2026-11-17T12:00:00.000Z')
    const data = JSON.parse(text)
    expect(data).toMatchObject({ schema: 'pulseops.status', version: 1, generatedAt: '2026-11-17T12:00:00.000Z', title: 'Northstar status' })
    expect(text.endsWith('\n')).toBe(true)
  })

  it('round trips: exporting then importing gives back the same workspace', async () => {
    const original = parseWorkspace(source)
    const text = exportJson(original, '2026-11-17T12:00:00.000Z')
    const imported: Workspace = await importStatus(asFile('status.json', text))
    expect(imported).toEqual(original)
    expect(exportJson(imported, '2026-11-17T12:00:00.000Z')).toBe(text)
  })

  it('names the file in import errors', async () => {
    await expect(importStatus(asFile('broken-backup.json', 'not json'))).rejects.toThrow('broken-backup.json: the file is not valid JSON')
    const data = clone()
    data.services[0].status = 'broken'
    await expect(importStatus(asFile('old.json', JSON.stringify(data)))).rejects.toThrow('old.json: services[0].status must be one of')
  })

  it('refuses files over the size limit before reading them', async () => {
    const big = { name: 'huge.json', size: MAX_FILE_BYTES + 1, text: () => Promise.reject(new Error('should not read')) } as unknown as File
    await expect(importStatus(big)).rejects.toThrow('huge.json: the file exceeds the 4 MiB limit')
  })
})
