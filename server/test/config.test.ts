import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'

describe('loadConfig', () => {
  it('uses safe defaults: no proxy trust, CORS off, quiet logs under test', () => {
    const config = loadConfig({ VITEST: 'true' })
    expect(config.trustProxy).toBe(false)
    expect(config.corsOrigins).toEqual([])
    expect(config.logLevel).toBe('silent')
    expect(config.port).toBe(4000)
  })

  it('logs at info outside tests unless LOG_LEVEL says otherwise', () => {
    expect(loadConfig({}).logLevel).toBe('info')
    expect(loadConfig({ LOG_LEVEL: 'warn' }).logLevel).toBe('warn')
  })

  it('takes TRUST_PROXY as a hop count and refuses true', () => {
    expect(loadConfig({ TRUST_PROXY: '2' }).trustProxy).toBe(2)
    expect(loadConfig({ TRUST_PROXY: '0' }).trustProxy).toBe(false)
    expect(() => loadConfig({ TRUST_PROXY: 'true' })).toThrow('TRUST_PROXY must be a whole number')
  })

  it('accepts exact origins only', () => {
    expect(loadConfig({ CORS_ORIGINS: 'https://a.example, http://localhost:5173' }).corsOrigins).toEqual([
      'https://a.example',
      'http://localhost:5173',
    ])
    expect(() => loadConfig({ CORS_ORIGINS: '*' })).toThrow('CORS_ORIGINS')
    expect(() => loadConfig({ CORS_ORIGINS: 'https://a.example/' })).toThrow('CORS_ORIGINS')
    expect(() => loadConfig({ CORS_ORIGINS: 'null' })).toThrow('CORS_ORIGINS')
  })

  it('rejects a port or limit that is not a number in range', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT must be a whole number')
    expect(() => loadConfig({ PORT: '70000' })).toThrow('PORT must be between 1 and 65535')
    expect(() => loadConfig({ RATE_LIMIT_MAX: '0' })).toThrow('RATE_LIMIT_MAX')
  })
})
