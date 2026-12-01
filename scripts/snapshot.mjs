// A consistent copy of the live database, and the check that it opens. Used by the updater's
// pre-release backup (production.mjs), the daily export (export.mjs) and the dashboard's
// "Download backup" (core/backup.ts).
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** The tables a check counts. */
export const TABLES = ['brands', 'profiles', 'posts', 'comments', 'runs', 'users']

/** A consistent copy of a live SQLite database, safe while the dashboard writes to it. Never copy
 * the .db file itself: with WAL on, the file alone can be missing committed writes or be torn. */
export function snapshotDb(src, dest) {
  if (!existsSync(src)) throw new Error(`No database at ${src}`)
  mkdirSync(dirname(dest), { recursive: true })
  rmSync(dest, { force: true })
  const db = new DatabaseSync(src, { readOnly: true, timeout: 30_000 })
  try {
    db.prepare('VACUUM INTO ?').run(dest)
  } finally {
    db.close()
  }
}

/** Opens a database read-only and reports its integrity and the row count of each main table. */
export function checkDb(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const integrity = db
      .prepare('PRAGMA integrity_check')
      .all()
      .map((r) => r.integrity_check)
      .join('; ')
    const counts = Object.fromEntries(
      TABLES.map((t) => [t, db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n]),
    )
    return { integrity, counts }
  } finally {
    db.close()
  }
}
