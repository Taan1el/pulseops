import { useEffect, useRef } from 'react'

/**
 * Puts focus back where it was when a dialog opened, once it closes. If that control is gone
 * (its row was removed, say) focus goes to the element named by `fallbackId` instead of the page body.
 * The opener is read during render, because the dialog's own autofocus runs before any effect.
 */
export function useReturnFocus(isOpen: boolean, fallbackId = 'dashboard-heading'): void {
  const opener = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)

  if (isOpen && !wasOpen.current) {
    opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    wasOpen.current = true
  }

  useEffect(() => {
    if (isOpen || !wasOpen.current) return
    wasOpen.current = false
    const target = opener.current?.isConnected && !(opener.current as HTMLButtonElement).disabled ? opener.current : document.getElementById(fallbackId)
    opener.current = null
    target?.focus()
  }, [isOpen, fallbackId])
}
