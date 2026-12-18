import { describe, expect, it, vi } from 'vitest'
import { describePersistence, requestPersistence } from './persistence'
import { describeSaveFailure, isQuotaError } from './storageErrors'

describe('isQuotaError', () => {
  it('recognises the quota error by name, legacy code and Firefox name', () => {
    expect(isQuotaError(new DOMException('full', 'QuotaExceededError'))).toBe(true)
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true)
    expect(isQuotaError({ code: 22 })).toBe(true)
  })

  it('does not mistake other failures for it', () => {
    expect(isQuotaError(new Error('Browser storage write failed.'))).toBe(false)
    expect(isQuotaError(null)).toBe(false)
    expect(isQuotaError('QuotaExceededError')).toBe(false)
  })
})

describe('describeSaveFailure', () => {
  it('tells the person to export a backup and free space when the store is full', () => {
    const text = describeSaveFailure(new DOMException('x', 'QuotaExceededError'))
    expect(text).toContain('Browser storage is full.')
    expect(text).toContain('Export status.json to keep a backup, free space in this browser, then try again.')
    expect(text).toContain('What is on screen is unchanged.')
  })

  it('keeps the reason and still points to the export for any other failure', () => {
    expect(describeSaveFailure(new Error('Transaction aborted'), 'The workspace was not cleared.')).toBe(
      'The workspace was not cleared. Transaction aborted. Export status.json to keep a backup, then try again.',
    )
    expect(describeSaveFailure('odd')).toContain('Browser storage failed.')
  })
})

describe('requestPersistence', () => {
  it('reports granted when the browser agrees, and asks once', async () => {
    const persist = vi.fn().mockResolvedValue(true)
    expect(await requestPersistence({ persist, persisted: vi.fn().mockResolvedValue(false) })).toBe('granted')
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('skips the request when persistence is already granted', async () => {
    const persist = vi.fn()
    expect(await requestPersistence({ persist, persisted: vi.fn().mockResolvedValue(true) })).toBe('granted')
    expect(persist).not.toHaveBeenCalled()
  })

  it('reports denied, and denied again when the call throws', async () => {
    expect(await requestPersistence({ persist: vi.fn().mockResolvedValue(false) })).toBe('denied')
    expect(await requestPersistence({ persist: vi.fn().mockRejectedValue(new Error('no')) })).toBe('denied')
  })

  it('reports unsupported where the API does not exist', async () => {
    expect(await requestPersistence(undefined)).toBe('unsupported')
    expect(await requestPersistence({})).toBe('unsupported')
  })

  it('has plain words for each result', () => {
    expect(describePersistence('granted')).toContain('agreed to keep your workspace')
    expect(describePersistence('denied')).toContain('Export status.json')
    expect(describePersistence('unsupported')).toContain('Export status.json')
    expect(describePersistence('unknown')).toBe('')
  })
})
