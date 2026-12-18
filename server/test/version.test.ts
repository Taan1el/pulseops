import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { createTestDatabase } from '../src/db/database.js'
import { readPackageVersion } from '../src/utils/version.js'

const created: string[] = []
afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempTree(version: string | null) {
  const root = mkdtempSync(path.join(tmpdir(), 'pulseops-version-'))
  created.push(root)
  if (version !== null) writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version }))
  const nested = path.join(root, 'dist', 'server', 'src')
  mkdirSync(nested, { recursive: true })
  return nested
}

describe('readPackageVersion', () => {
  it('finds the version in a package.json above the start folder', () => {
    expect(readPackageVersion(tempTree('7.8.9'))).toBe('7.8.9')
  })

  it('skips a package.json without a version', () => {
    const nested = tempTree(null)
    writeFileSync(path.join(nested, 'package.json'), '{ not json')
    expect(typeof readPackageVersion(nested)).toBe('string')
  })
})

describe('GET /api/health version', () => {
  it('reports the version from the server package.json', async () => {
    const expected = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')).version
    const db = createTestDatabase()
    const res = await request(createApp(db)).get('/api/health')
    db.close()
    expect(res.body.version).toBe(expected)
  })
})
