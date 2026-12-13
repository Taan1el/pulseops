import { parseWorkspace, type Workspace } from './status.js'

const MAX_BYTES = 4 * 1024 * 1024
const WORKER_THRESHOLD = 256 * 1024
const WORKER_TIMEOUT_MS = 30_000
let requestId = 0

interface WorkerResponse { id: number; workspace?: Workspace; error?: string }

export function importStatus(file: File): Promise<Workspace> {
  const name = file.name || 'Selected file'
  if (file.size > MAX_BYTES) return Promise.reject(new Error(`${name}: file exceeds the 4 MiB limit`))
  if (file.size <= WORKER_THRESHOLD || typeof Worker === 'undefined') {
    return file.text().then(parseWorkspace).catch((error: unknown) => {
      throw new Error(`${name}: ${error instanceof Error ? error.message : 'could not read file'}`)
    })
  }

  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./status.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      reject(new Error(`${name}: could not start background parser`))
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
      finish(() => event.data.workspace
        ? resolve(event.data.workspace)
        : reject(new Error(`${name}: ${event.data.error || 'could not parse workspace file'}`)))
    })
    worker.addEventListener('error', () => finish(() => reject(new Error(`${name}: could not parse workspace file`))), { once: true })
    try { worker.postMessage({ id, file }) } catch { finish(() => reject(new Error(`${name}: could not send file to background parser`))) }
  })
}
