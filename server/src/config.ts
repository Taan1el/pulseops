export interface Config {
  port: number
  databasePath: string
  /** Number of reverse proxies in front of the server, or false when there are none. */
  trustProxy: number | false
  /** Exact origins allowed to call the API from another site. Empty means CORS stays off. */
  corsOrigins: string[]
  logLevel: string
  rateLimitWindowMs: number
  rateLimitMax: number
  rateLimitWriteMax: number
  shutdownTimeoutMs: number
}

type Env = Record<string, string | undefined>

function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  if (!/^\d+$/.test(raw.trim())) throw new Error(`${name} must be a whole number`)
  const value = Number(raw)
  if (value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}`)
  return value
}

/** Reads and checks the environment once at startup, so a typo stops the server instead of changing behavior. */
export function loadConfig(env: Env = process.env): Config {
  const trustProxy = integer(env, 'TRUST_PROXY', 0, 0, 32)
  const origins = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  for (const origin of origins) {
    let parsed: URL
    try {
      parsed = new URL(origin)
    } catch {
      throw new Error('CORS_ORIGINS must be a comma separated list of origins such as https://status.example.com')
    }
    if (!/^https?:$/.test(parsed.protocol) || parsed.origin !== origin) {
      throw new Error('CORS_ORIGINS must be a comma separated list of origins such as https://status.example.com')
    }
  }
  const underTest = env.NODE_ENV === 'test' || env.VITEST !== undefined
  return {
    port: integer(env, 'PORT', 4000, 1, 65535),
    databasePath: env.DATABASE_PATH || './data/pulseops.db',
    trustProxy: trustProxy > 0 ? trustProxy : false,
    corsOrigins: origins,
    logLevel: env.LOG_LEVEL || (underTest ? 'silent' : 'info'),
    rateLimitWindowMs: integer(env, 'RATE_LIMIT_WINDOW_MS', 60_000, 1000, 3_600_000),
    rateLimitMax: integer(env, 'RATE_LIMIT_MAX', 300, 1, 100_000),
    rateLimitWriteMax: integer(env, 'RATE_LIMIT_WRITE_MAX', 60, 1, 100_000),
    shutdownTimeoutMs: integer(env, 'SHUTDOWN_TIMEOUT_MS', 10_000, 100, 120_000),
  }
}
