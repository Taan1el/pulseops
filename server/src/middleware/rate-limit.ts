import type { RequestHandler } from 'express'
import { HttpError } from '../utils/http-error.js'

interface Options {
  windowMs: number
  max: number
  /** Which requests count. Defaults to all of them. */
  applies?: (method: string, path: string) => boolean
  now?: () => number
}

interface Bucket {
  count: number
  resetAt: number
}

const SWEEP_AT = 10_000

/**
 * A fixed window counter per client address. The address comes from req.ip, so it only honors a
 * forwarding header when the server was told how many proxies to trust.
 */
export function createRateLimiter({ windowMs, max, applies, now = Date.now }: Options): RequestHandler {
  const buckets = new Map<string, Bucket>()

  return (req, res, next) => {
    if (applies && !applies(req.method, req.path)) {
      next()
      return
    }
    const time = now()
    if (buckets.size >= SWEEP_AT) {
      for (const [key, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(key)
    }
    const key = req.ip ?? 'unknown'
    let bucket = buckets.get(key)
    if (!bucket || bucket.resetAt <= time) {
      bucket = { count: 0, resetAt: time + windowMs }
      buckets.set(key, bucket)
    }
    bucket.count += 1
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - time) / 1000))
    res.setHeader('RateLimit-Limit', String(max))
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - bucket.count)))
    res.setHeader('RateLimit-Reset', String(resetSeconds))
    if (bucket.count > max) {
      next(new HttpError(429, `Too many requests. Try again in ${resetSeconds} seconds.`, { 'Retry-After': String(resetSeconds) }))
      return
    }
    next()
  }
}

export const isWrite = (method: string): boolean => method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
