import { HttpError } from './utils/http-error.js'

// Largest accepted values. The browser editor uses the same sizes for its own workspace.
export const LIMITS = {
  serviceName: 100,
  serviceDescription: 1000,
  slug: 80,
  incidentTitle: 200,
  text: 5000,
} as const

export const SERVICE_TIERS = ['critical', 'standard', 'internal'] as const
export const SERVICE_STATUSES = ['operational', 'degraded', 'outage', 'maintenance'] as const
export const INCIDENT_SEVERITIES = ['p1', 'p2', 'p3', 'p4'] as const
export const INCIDENT_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const

const MAX_ID = 2_147_483_647

function bad(message: string): never {
  throw new HttpError(400, message)
}

/** A route id must be a plain positive whole number. */
export function parseId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^[1-9]\d{0,9}$/.test(raw) || Number(raw) > MAX_ID) {
    bad('The id in the path must be a positive whole number')
  }
  return Number(raw)
}

/** Requires a JSON object and rejects any field that is not on the allowlist. */
export function bodyObject(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    bad('The request body must be a JSON object')
  }
  const object = body as Record<string, unknown>
  const unknown = Object.keys(object).filter((key) => !allowed.includes(key))
  if (unknown.length > 0) {
    bad(`Unknown field${unknown.length > 1 ? 's' : ''}: ${unknown.slice(0, 5).join(', ')}. Allowed fields: ${allowed.join(', ')}`)
  }
  return object
}

/** Same allowlist rule for query strings. A repeated key arrives as an array and is refused. */
export function queryObject(query: unknown, allowed: readonly string[]): Record<string, string> {
  const object = (query ?? {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(object)) {
    if (!allowed.includes(key)) bad(`Unknown query parameter: ${key.slice(0, 40)}. Allowed: ${allowed.join(', ') || 'none'}`)
    if (typeof value !== 'string') bad(`Query parameter ${key} must be given once as plain text`)
  }
  return object as Record<string, string>
}

export function present(object: Record<string, unknown>, field: string): boolean {
  return object[field] !== undefined && object[field] !== null && object[field] !== ''
}

export function text(object: Record<string, unknown>, field: string, max: number): string | undefined {
  const value = object[field]
  if (value === undefined) return undefined
  if (typeof value !== 'string') bad(`${field} must be text`)
  if (value.trim().length === 0) bad(`${field} cannot be empty`)
  if (value.length > max) bad(`${field} can be at most ${max} characters; this one has ${value.length}`)
  return value
}

export function oneOf<T extends string>(
  object: Record<string, unknown>,
  field: string,
  values: readonly T[],
  message: string,
): T | undefined {
  const value = object[field]
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) bad(message)
  return value as T
}

export function positiveInteger(object: Record<string, unknown>, field: string): number | undefined {
  const value = object[field]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_ID) {
    bad(`${field} must be a positive whole number`)
  }
  return value
}

export function atLeastOne(object: Record<string, unknown>): void {
  if (Object.keys(object).length === 0) bad('Provide at least one field to change')
}

export const listOf = (values: readonly string[]) => values.join(', ')
