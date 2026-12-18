import type {
  ApiResponse,
  CreateIncidentDto,
  CreateServiceDto,
  AddIncidentUpdateDto,
  Incident,
  IncidentUpdate,
  Service,
  SystemMetrics,
  UpdateIncidentDto,
} from '../../../shared/types'
import { demoApi } from './demoApi'

const BASE_URL = '/api'

interface ErrorBody {
  detail?: unknown
  error?: unknown
  title?: unknown
}

const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)

/**
 * The server answers errors as application/problem+json (RFC 9457) and still sends the older
 * `error` field. A body in either shape is read as JSON; anything else falls back to the status line.
 */
export async function errorMessage(res: Response): Promise<string> {
  const body: ErrorBody | null = await res.json().catch(() => null)
  return (
    nonEmpty(body?.detail) ?? nonEmpty(body?.error) ?? nonEmpty(body?.title) ?? `HTTP ${res.status}: ${res.statusText || 'Request failed'}`
  )
}

export async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw new Error(await errorMessage(res))
  }
  const json: ApiResponse<T> = await res.json()
  if (!json.success && json.error) {
    throw new Error(json.error)
  }
  return json.data as T
}

/** Pass the ETag from getIncidentVersion so a change made by someone else is refused instead of overwritten. */
export interface WriteOptions {
  ifMatch?: string | null
}

const jsonHeaders = (options?: WriteOptions): Record<string, string> => ({
  'Content-Type': 'application/json',
  ...(options?.ifMatch ? { 'If-Match': options.ifMatch } : {}),
})

export const httpApi = {
  async getHealth(): Promise<{ status: string; database: string }> {
    const res = await fetch(`${BASE_URL}/health`)
    return res.json()
  },

  async getServices(): Promise<Service[]> {
    const res = await fetch(`${BASE_URL}/services`)
    return handleResponse<Service[]>(res)
  },

  async createService(dto: CreateServiceDto): Promise<Service> {
    const res = await fetch(`${BASE_URL}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    return handleResponse<Service>(res)
  },

  async getIncidents(status?: string): Promise<Incident[]> {
    const url = status ? `${BASE_URL}/incidents?status=${status}` : `${BASE_URL}/incidents`
    const res = await fetch(url)
    return handleResponse<Incident[]>(res)
  },

  async getIncident(id: number): Promise<Incident> {
    const res = await fetch(`${BASE_URL}/incidents/${id}`)
    return handleResponse<Incident>(res)
  },

  async getIncidentVersion(id: number): Promise<{ incident: Incident; etag: string | null }> {
    const res = await fetch(`${BASE_URL}/incidents/${id}`)
    const incident = await handleResponse<Incident>(res)
    return { incident, etag: res.headers.get('ETag') }
  },

  async updateIncident(id: number, patch: UpdateIncidentDto, options?: WriteOptions): Promise<Incident> {
    const res = await fetch(`${BASE_URL}/incidents/${id}`, {
      method: 'PATCH',
      headers: jsonHeaders(options),
      body: JSON.stringify(patch),
    })
    return handleResponse<Incident>(res)
  },

  async deleteIncident(id: number, options?: WriteOptions): Promise<{ id: number }> {
    const res = await fetch(`${BASE_URL}/incidents/${id}`, {
      method: 'DELETE',
      headers: options?.ifMatch ? { 'If-Match': options.ifMatch } : undefined,
    })
    return handleResponse<{ id: number }>(res)
  },

  async createIncident(dto: CreateIncidentDto): Promise<Incident> {
    const res = await fetch(`${BASE_URL}/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    return handleResponse<Incident>(res)
  },

  async addIncidentUpdate(
    incidentId: number,
    dto: AddIncidentUpdateDto,
  ): Promise<{ incident: Incident; update: IncidentUpdate }> {
    const res = await fetch(`${BASE_URL}/incidents/${incidentId}/updates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    return handleResponse<{ incident: Incident; update: IncidentUpdate }>(res)
  },

  async getMetrics(): Promise<SystemMetrics> {
    const res = await fetch(`${BASE_URL}/metrics`)
    return handleResponse<SystemMetrics>(res)
  },
}

// The GitHub Pages build has no server behind it, so it ships with
// VITE_DEMO_MODE=true (see package.json's build:pages script) and every
// caller gets the in-browser demoApi instead, transparently: both objects
// expose the same functions with the same return shapes.
export const api = import.meta.env.VITE_DEMO_MODE === 'true' ? demoApi : httpApi
