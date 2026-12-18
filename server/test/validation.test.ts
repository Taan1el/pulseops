import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { makeApp } from './helpers.js'

function api() {
  const { app, db } = makeApp()
  return { app, close: () => db.close() }
}

describe('request validation', () => {
  it('rejects a field that is not on the allowlist instead of dropping it', async () => {
    const { app, close } = api()
    const res = await request(app).post('/api/services').send({ name: 'A', description: 'B', isAdmin: true })
    close()
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Unknown field: isAdmin. Allowed fields: name, slug, description, tier, status')
  })

  it('rejects a body that is not an object', async () => {
    const { app, close } = api()
    const res = await request(app).post('/api/incidents').set('Content-Type', 'application/json').send('[1,2]')
    close()
    expect(res.status).toBe(400)
  })

  it('checks types and lengths and keeps the entered text out of the way', async () => {
    const { app, close } = api()
    const wrongType = await request(app).post('/api/services').send({ name: 42, description: 'B' })
    const tooLong = await request(app).post('/api/services').send({ name: 'n'.repeat(101), description: 'B' })
    const blank = await request(app).post('/api/services').send({ name: '   ', description: 'B' })
    const badSlug = await request(app).post('/api/services').send({ name: 'A', description: 'B', slug: 'Not A Slug' })
    close()
    expect(wrongType.body.error).toBe('name must be text')
    expect(tooLong.body.error).toBe('name can be at most 100 characters; this one has 101')
    expect(blank.body.error).toBe('name cannot be empty')
    expect(badSlug.body.error).toBe('slug can only use lowercase letters, digits and single hyphens')
  })

  it('requires serviceId to be a whole number, not text or a fraction', async () => {
    const { app, close } = api()
    const base = { title: 'T', severity: 'p3', summary: 'S' }
    const text = await request(app).post('/api/incidents').send({ ...base, serviceId: '1' })
    const fraction = await request(app).post('/api/incidents').send({ ...base, serviceId: 1.5 })
    close()
    expect(text.status).toBe(400)
    expect(text.body.error).toBe('serviceId must be a positive whole number')
    expect(fraction.status).toBe(400)
  })

  it('limits the incident title and summary', async () => {
    const { app, close } = api()
    const title = await request(app).post('/api/incidents').send({ title: 't'.repeat(201), severity: 'p3', serviceId: 1, summary: 'S' })
    const summary = await request(app).post('/api/incidents').send({ title: 'T', severity: 'p3', serviceId: 1, summary: 's'.repeat(5001) })
    close()
    expect(title.body.error).toContain('title can be at most 200')
    expect(summary.body.error).toContain('summary can be at most 5000')
  })

  it('validates path ids', async () => {
    const { app, close } = api()
    const words = await request(app).get('/api/services/abc')
    const negative = await request(app).get('/api/incidents/-1')
    const huge = await request(app).get('/api/incidents/99999999999999999999')
    const padded = await request(app).get('/api/incidents/01')
    close()
    for (const res of [words, negative, huge, padded]) {
      expect(res.status).toBe(400)
      expect(res.body.error).toBe('The id in the path must be a positive whole number')
    }
  })

  it('validates and allowlists query parameters', async () => {
    const { app, close } = api()
    const unknown = await request(app).get('/api/incidents?sort=desc')
    const status = await request(app).get('/api/incidents?status=nope')
    const repeated = await request(app).get('/api/incidents?status=resolved&status=identified')
    const service = await request(app).get('/api/incidents?serviceId=one')
    const fine = await request(app).get('/api/incidents?status=resolved&serviceId=1')
    close()
    expect(unknown.status).toBe(400)
    expect(status.body.error).toContain('Invalid status filter')
    expect(repeated.status).toBe(400)
    expect(service.body.error).toBe('serviceId must be a positive whole number')
    expect(fine.status).toBe(200)
  })

  it('refuses an empty PATCH', async () => {
    const { app, close } = api()
    const service = await request(app).patch('/api/services/1').send({})
    const incident = await request(app).patch('/api/incidents/1').send({})
    close()
    expect(service.body.error).toBe('Provide at least one field to change')
    expect(incident.status).toBe(400)
  })

  it('keeps every SQL statement parameterized', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const path = await import('node:path')
    const root = path.resolve(__dirname, '../src')
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(file)
        else if (file.endsWith('.ts') && !file.endsWith('schema.ts') && !file.endsWith('seed.ts')) {
          const text = readFileSync(file, 'utf8')
          // A template literal handed to a query method must interpolate only the fixed column list.
          for (const match of text.matchAll(/(?:queryAll|queryOne|execute|prepare)(?:<[^>]*>)?\(\s*`[^`]*\$\{[^}]*\}[^`]*`/g)) {
            if (!/\$\{sets\.join\(', '\)\}/.test(match[0])) offenders.push(`${path.relative(root, file)}: ${match[0].slice(0, 60)}`)
          }
        }
      }
    }
    walk(root)
    expect(offenders).toEqual([])
  })
})
