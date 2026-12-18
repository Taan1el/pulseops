import type { Logger } from 'pino'

/** Shared flag the readiness route reads, so traffic stops being sent before the server closes. */
export interface Lifecycle {
  shuttingDown: boolean
}

export const createLifecycle = (): Lifecycle => ({ shuttingDown: false })

interface ClosableServer {
  close(callback?: (err?: Error) => void): unknown
  closeIdleConnections?: () => void
  closeAllConnections?: () => void
}

interface ShutdownOptions {
  server: ClosableServer
  closeDatabase: () => void
  lifecycle: Lifecycle
  logger: Pick<Logger, 'info' | 'error'>
  timeoutMs: number
  exit: (code: number) => void
}

/**
 * Builds the handler for SIGTERM and SIGINT. It runs once: readiness fails first, then the
 * server stops taking connections and drops idle keep-alive ones, then the database closes.
 * If that does not finish in time the process exits with a failure code instead of hanging.
 */
export function createShutdown({ server, closeDatabase, lifecycle, logger, timeoutMs, exit }: ShutdownOptions) {
  let started = false
  return function shutdown(signal: string): void {
    if (started) return
    started = true
    lifecycle.shuttingDown = true
    logger.info({ signal }, 'shutdown started')

    const timer = setTimeout(() => {
      logger.error({ timeoutMs }, 'shutdown timed out, forcing exit')
      server.closeAllConnections?.()
      exit(1)
    }, timeoutMs)
    timer.unref?.()

    server.close((err) => {
      clearTimeout(timer)
      try {
        closeDatabase()
      } catch (closeError) {
        logger.error({ err: closeError }, 'database did not close cleanly')
        exit(1)
        return
      }
      if (err) {
        logger.error({ err }, 'server did not close cleanly')
        exit(1)
        return
      }
      logger.info('shutdown complete')
      exit(0)
    })
    server.closeIdleConnections?.()
  }
}
