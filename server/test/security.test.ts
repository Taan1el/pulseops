import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { makeApp } from './helpers.js'

describe('response headers', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('sends the hardened header set on API responses', async () => {
    const { app, db } = makeApp()
    const res = await request(app).get('/api/services')
    db.close()
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(res.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()')
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin')
  })

  it('marks every /api response no-store, including errors', async () => {
    const { app, db } = makeApp()
    const ok = await request(app).get('/api/services')
    const missing = await request(app).get('/api/nothing-here')
    db.close()
    expect(ok.headers['cache-control']).toBe('no-store')
    expect(missing.headers['cache-control']).toBe('no-store')
  })

  it('gives the served client page a CSP that matches the published build', async () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'pulseops-csp-'))
    dirs.push(dist)
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>PulseOps</title>')
    const { app, db } = makeApp({}, {}, dist)
    const res = await request(app).get('/')
    db.close()
    const csp = res.headers['content-security-policy']
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).toContain("form-action 'none'")
    expect(csp).not.toContain('unsafe-eval')
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/)
    expect(csp).not.toContain('upgrade-insecure-requests')
  })
})
