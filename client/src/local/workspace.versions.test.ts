import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadWorkspaceSnapshot, saveWorkspace } from './workspace'

afterEach(() => vi.restoreAllMocks())

describe('upgrades from another tab', () => {
  it('shows a message and recovers when the upgrade is blocked by an open tab', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
      const request = {} as IDBOpenDBRequest
      queueMicrotask(() => (request.onblocked as (() => void) | null)?.())
      return request
    })
    await expect(loadWorkspaceSnapshot()).rejects.toThrow('Close other PulseOps tabs to update browser storage.')
    open.mockRestore()
    // Closing the other tab is enough; the next attempt opens normally.
    await expect(loadWorkspaceSnapshot()).resolves.toMatchObject({ revision: expect.any(Number) })
  })

  // Last: this leaves the database at version 2, which the app would refuse to open.
  it('closes its connection when another tab asks for a newer version, so that tab is not blocked', async () => {
    await saveWorkspace({ synthetic: true })
    const blocked = vi.fn()
    const upgraded = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('pulseops-local', 2)
      request.onblocked = blocked
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)
    })
    expect(blocked).not.toHaveBeenCalled()
    upgraded.close()
  })
})
