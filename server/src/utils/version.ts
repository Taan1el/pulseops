import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Reads the version from the nearest package.json at or above `startDir`.
 * The same code runs from src/ under tsx and from dist/server/src/ after
 * tsc, so it walks up instead of assuming a depth.
 */
export function readPackageVersion(startDir: string): string {
  let dir = path.resolve(startDir)
  for (;;) {
    const file = path.join(dir, 'package.json')
    if (existsSync(file)) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown }
        if (typeof parsed.version === 'string') return parsed.version
      } catch {
        // An unreadable package.json is skipped; keep looking upward.
      }
    }
    const parent = path.dirname(dir)
    if (parent === dir) return 'unknown'
    dir = parent
  }
}

export const APP_VERSION = readPackageVersion(path.dirname(fileURLToPath(import.meta.url)))
