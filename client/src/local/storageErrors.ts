/** True when the browser refused a write because the origin is out of storage space. */
export function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  // 22 is the legacy code; 1014 is how older Firefox reported the same thing.
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014;
}

const reasonOf = (error: unknown): string => {
  // A DOMException from another realm is not always an Error instance, so read the message directly.
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : undefined;
  const text = typeof message === 'string' && message ? message : 'Browser storage failed.';
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

/**
 * Words for a failed write. The saved workspace and what is on screen are left as they were,
 * so the first thing to tell the person is how to keep a copy.
 */
export function describeSaveFailure(error: unknown, outcome = 'The change was not saved.'): string {
  if (isQuotaError(error)) {
    return `Browser storage is full. ${outcome} Export status.json to keep a backup, free space in this browser, then try again. What is on screen is unchanged.`;
  }
  return `${outcome} ${reasonOf(error)} Export status.json to keep a backup, then try again.`;
}
