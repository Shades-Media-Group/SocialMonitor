import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDb } from '../apps/app/src/core/db.ts'
import { checkDb, snapshotDb } from './snapshot.mjs'

const dirs: string[] = []
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sm-snapshot-test-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('database snapshot', () => {
  it('copies a live WAL database consistently, without the open transaction', () => {
    const dir = temp()
    const live = openDb(join(dir, 'socialmonitor.db'))
    live.prepare('INSERT INTO brands (name) VALUES (?)').run('Tavelo')
    live.exec('BEGIN')
    live.prepare('INSERT INTO brands (name) VALUES (?)').run('Uncommitted')

    const copy = join(dir, 'snap', 'socialmonitor.db')
    snapshotDb(join(dir, 'socialmonitor.db'), copy)
    live.exec('COMMIT')
    live.close()

    const { integrity, counts } = checkDb(copy)
    expect(integrity).toBe('ok')
    expect(counts.brands).toBe(1)
    expect(counts.comments).toBe(0)
  })

  it('refuses a missing database instead of backing up nothing', () => {
    const dir = temp()
    expect(() => snapshotDb(join(dir, 'none.db'), join(dir, 'out.db'))).toThrow(/No database/)
  })
})
