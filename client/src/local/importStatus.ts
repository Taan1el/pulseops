import { MAX_FILE_BYTES, parseWorkspace, type Workspace } from './status.js'

const WORKER_THRESHOLD = 256 * 1024
const WORKER_TIMEOUT_MS = 30_000
let requestId = 0

interface WorkerResponse { id: number; workspace?: Workspace; error?: string }

/**
 * Reads and validates a status.json file. Large files are parsed in a worker so
 * the page stays responsive. Every message starts with the file name.
 */
export function importStatus(file: File): Promise<Workspace> {
  const name = file.name || 'Selected file'
  if (file.size > MAX_FILE_BYTES) return Promise.reject(new Error(`${name}: the file exceeds the 4 MiB limit`))
  if (file.size <= WORKER_THRESHOLD || typeof Worker === 'undefined') {
    return file.text().then(parseWorkspace).catch((error: unknown) => {
      throw new Error(`${name}: ${error instanceof Error ? error.message : 'the file could not be read'}`)
    })
  }

  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./status.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      reject(new Error(`${name}: the background parser could not start`))
      return
    }
    const id = ++requestId
    let settled = false
    const finish = (callback: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.terminate()
      callback()
    }
    const timer = setTimeout(() => finish(() => reject(new Error(`${name}: parsing timed out after 30 seconds`))), WORKER_TIMEOUT_MS)
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      if (event.data?.id !== id) return
      finish(() => (event.data.workspace
        ? resolve(event.data.workspace)
        : reject(new Error(`${name}: ${event.data.error || 'the file could not be parsed'}`))))
    })
    worker.addEventListener('error', () => finish(() => reject(new Error(`${name}: the file could not be parsed`))), { once: true })
    try {
      worker.postMessage({ id, file })
    } catch {
      finish(() => reject(new Error(`${name}: the file could not be sent to the background parser`)))
    }
  })
}
