export type Persistence = 'unknown' | 'granted' | 'denied' | 'unsupported';

interface StorageLike {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}

/**
 * Asks the browser to keep this site's data when it needs space. Without it a browser may evict
 * the workspace (Safari can after seven days without a visit). The browser decides; this reports it.
 */
export async function requestPersistence(storage: StorageLike | undefined = typeof navigator === 'undefined' ? undefined : navigator.storage): Promise<Persistence> {
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';
  try {
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function describePersistence(result: Persistence): string {
  switch (result) {
    case 'granted': return 'This browser has agreed to keep your workspace until you clear site data.';
    case 'denied': return 'This browser did not promise to keep your workspace and may remove it when space runs low. Export status.json to keep a copy.';
    case 'unsupported': return 'This browser cannot promise to keep your workspace. Export status.json to keep a copy.';
    default: return '';
  }
}
