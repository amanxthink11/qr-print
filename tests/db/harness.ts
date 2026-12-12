// Runs the real supabase/migrations/*.sql in an in-memory Postgres (PGlite)
// on top of a small Supabase stub, and lets tests act as anon, a signed-in
// shop owner, or the service role. No network, no real project.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const root = join(__dirname, '..', '..')

export type Actor = { role: 'anon' } | { role: 'authenticated'; userId: string } | { role: 'service_role' }

export const ANON: Actor = { role: 'anon' }
export const SERVICE: Actor = { role: 'service_role' }
export const user = (userId: string): Actor => ({ role: 'authenticated', userId })

export class TestDb {
  private constructor(readonly pg: PGlite) {}

  /** `until`: apply only migrations whose version is <= this (e.g. the production state). */
  static async create(opts: { until?: string } = {}): Promise<TestDb> {
    const pg = await PGlite.create()
    await pg.exec(readFileSync(join(root, 'tests', 'db', 'supabaseStub.sql'), 'utf8'))
    const db = new TestDb(pg)
    await db.migrate({ to: opts.until })
    return db
  }

  /** Applies migrations with from < version <= to (by file-name version). */
  async migrate(range: { from?: string; to?: string } = {}): Promise<string[]> {
    const dir = join(root, 'supabase', 'migrations')
    const applied: string[] = []
    for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
      const version = f.slice(0, 14)
      if (range.from && version <= range.from) continue
      if (range.to && version > range.to) continue
      try {
        await this.pg.exec(readFileSync(join(dir, f), 'utf8'))
        applied.push(version)
      } catch (e) {
        throw new Error(`migration ${f} failed: ${(e as Error).message}`)
      }
    }
    return applied
  }

  /** Runs one statement as `actor`. Throws on database errors. */
  async as<T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []): Promise<T[]> {
    return this.pg.transaction(async tx => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [actor.role === 'authenticated' ? actor.userId : ''])
      await tx.exec(`set local role ${actor.role}`)
      const res = await tx.query<T>(sql, params)
      return res.rows
    })
  }

  /** As `as`, but returns the error message instead of throwing. */
  async tryAs(actor: Actor, sql: string, params: unknown[] = []): Promise<{ rows?: Record<string, unknown>[]; error?: string }> {
    try {
      return { rows: await this.as(actor, sql, params) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }

  /** Superuser access for arranging test data. */
  async admin<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pg.query<T>(sql, params)).rows
  }

  close() {
    return this.pg.close()
  }
}

export const sha256Hex = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')
