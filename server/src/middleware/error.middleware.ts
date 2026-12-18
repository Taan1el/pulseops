import type { Request, Response, NextFunction, ErrorRequestHandler } from 'express'
import { STATUS_CODES } from 'node:http'
import { HttpError } from '../utils/http-error.js'

interface ParserError {
  status?: number
  statusCode?: number
  type?: string
  expose?: boolean
}

// body-parser reports its own failures with a status and a type. Only these are mapped to
// a client message; their own text is never sent.
function describeParserError(err: unknown): { status: number; detail: string } | null {
  if (!(err instanceof Error)) return null
  const info = err as Error & ParserError
  switch (info.type) {
    case 'entity.too.large':
      return { status: 413, detail: 'The request body is too large. The limit is 16 KB.' }
    case 'entity.parse.failed':
      return { status: 400, detail: 'Invalid JSON in request body' }
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return { status: 415, detail: 'Send the body as uncompressed UTF-8 JSON.' }
    case 'request.aborted':
    case 'request.size.invalid':
    case 'stream.encoding.set':
      return { status: 400, detail: 'The request body could not be read.' }
    default:
      return null
  }
}

export function problemBody(req: Request, status: number, detail: string, legacyError: string = detail) {
  return {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    detail,
    ...(req.id !== undefined ? { instance: `urn:pulseops:request:${String(req.id)}` } : {}),
    // The original fields stay so existing clients keep working.
    success: false,
    error: legacyError,
  }
}

export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (res.headersSent) {
    next(err)
    return
  }

  // HttpError is thrown deliberately by route handlers for expected failures
  // (not found, conflict, validation), so its message is safe to return.
  // Anything else is an unexpected failure (a database or programming error)
  // and its message or stack must never reach the client.
  let status = 500
  let detail = 'The server could not complete the request. Quote the request id if you report it.'
  let legacyError = 'Internal Server Error'
  let headers: Record<string, string> = {}

  if (err instanceof HttpError) {
    status = err.status
    detail = err.message
    legacyError = err.message
    headers = err.headers
  } else {
    const parser = describeParserError(err)
    if (parser) {
      status = parser.status
      detail = parser.detail
      legacyError = parser.detail
    }
  }

  if (status >= 500) req.log.error({ err }, 'request failed')
  else req.log.warn({ status, detail }, 'request rejected')

  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value)
  res.status(status).type('application/problem+json').json(problemBody(req, status, detail, legacyError))
}

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction) => {
  next(new HttpError(404, `Endpoint not found: ${req.method} ${req.originalUrl.slice(0, 120)}`))
}
