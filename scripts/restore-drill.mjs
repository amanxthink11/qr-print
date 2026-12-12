// Restore drill: loads a logical backup (JSON on stdin, never written to disk)
// into a scratch in-memory Postgres built from the repo's migrations up to
// the production version, then checks row counts and schema parity.
// Usage (PowerShell): <decrypt> | node scripts/restore-drill.mjs 20261212000000
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const until = process.argv[2]
if (!until) throw new Error('usage: restore-drill.mjs <migration version>')
const root = join(import.meta.dirname, '..')
// PowerShell pipes add a byte-order mark. Never echo the input: it holds personal data.
const input = readFileSync(0, 'utf8').replace(/^﻿/, '')
let backup
try {
  backup = JSON.parse(input)
} catch {
  console.error('RESTORE-DRILL: input is not valid backup JSON (contents not shown)')
  process.exit(2)
}
const t = backup.tables

const pg = await PGlite.create()
await pg.exec(readFileSync(join(root, 'tests', 'db', 'supabaseStub.sql'), 'utf8'))
const dir = join(root, 'supabase', 'migrations')
for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  if (f.slice(0, 14) <= until) await pg.exec(readFileSync(join(dir, f), 'utf8'))
}

const load = async (table, rows, cols) => {
  if (!rows?.length) return 0
  const list = cols ? cols.join(', ') : '*'
  await pg.query(
    `insert into ${table} ${cols ? `(${list})` : ''} select ${list} from json_populate_recordset(null::${table}, $1::json)`,
    [JSON.stringify(rows)],
  )
  return rows.length
}

const results = []
const check = (name, ok, detail = '') => results.push({ name, ok, detail })

// Restore in dependency order (the stub auth.users has only id + email).
await load('auth.users', t['auth.users'], ['id', 'email'])
await load('public.shops', t['public.shops'])
await pg.exec('alter table public.print_jobs disable trigger user') // keep original updated_at values
await load('public.print_jobs', t['public.print_jobs'])
await pg.exec('alter table public.print_jobs enable trigger user')
await load('public.billing_events', t['public.billing_events'])

for (const [table, key] of [['public.shops', 'public.shops'], ['public.print_jobs', 'public.print_jobs'], ['public.billing_events', 'public.billing_events'], ['auth.users', 'auth.users']]) {
  const n = (await pg.query(`select count(*)::int n from ${table}`)).rows[0].n
  check(`row count ${table}`, n === (t[key]?.length ?? 0), `${n} restored / ${t[key]?.length ?? 0} in backup`)
}

// Spot-check content survives exactly (ids, statuses, plans).
const shopIds = (await pg.query(`select id, plan from public.shops order by id`)).rows
check('shop ids and plans identical', JSON.stringify(shopIds) === JSON.stringify(t['public.shops'].map(s => ({ id: s.id, plan: s.plan })).sort((a, b) => a.id.localeCompare(b.id))))
const jobs = (await pg.query(`select id::text, status::text from public.print_jobs order by id`)).rows
const backupJobs = t['public.print_jobs'].map(j => ({ id: j.id, status: j.status })).sort((a, b) => a.id.localeCompare(b.id))
check('job ids and statuses identical', JSON.stringify(jobs) === JSON.stringify(backupJobs))

// Schema parity: production function and constraint definitions vs. repo migrations.
const norm = s => s.replace(/\s+/g, ' ').trim()
const localFns = Object.fromEntries((await pg.query(`select p.proname, pg_get_functiondef(p.oid) def from pg_proc p where p.pronamespace = 'public'::regnamespace`)).rows.map(r => [r.proname, norm(r.def)]))
const prodFns = t['schema.functions'] ?? []
const fnDiff = prodFns.filter(f => localFns[f.proname] !== norm(f.def)).map(f => f.proname)
check('function definitions match the repo', fnDiff.length === 0 && prodFns.length === Object.keys(localFns).length, fnDiff.length ? `differ: ${fnDiff.join(', ')}` : `${prodFns.length} functions`)
const localCons = new Set((await pg.query(`select conrelid::regclass::text tbl, conname, pg_get_constraintdef(oid) def from pg_constraint where connamespace = 'public'::regnamespace and contype <> 'n'`)).rows /* PG 18+ lists NOT NULL as constraints; production (PG 17) does not */.map(r => `${r.tbl}|${r.conname}|${norm(r.def)}`))
const prodCons = (t['schema.constraints'] ?? []).map(r => `${r.tbl}|${r.conname}|${norm(r.def)}`)
const consDiff = prodCons.filter(c => !localCons.has(c))
check('constraints match the repo', consDiff.length === 0 && prodCons.length === localCons.size, consDiff.length ? `differ: ${consDiff.map(c => c.split('|')[1]).join(', ')}` : `${prodCons.length} constraints`)

// The restored database works: public RPC answers for the restored shop.
const shopId = t['public.shops'][0]?.id
if (shopId) {
  const card = (await pg.query(`select id from public.shop_public($1)`, [shopId])).rows
  check('restored shop is served by shop_public()', card.length === 1)
}

// Optional dress rehearsal: apply the pending migrations to the restored copy.
if (process.argv.includes('--rehearse')) {
  const pending = readdirSync(dir).filter(f => f.endsWith('.sql') && f.slice(0, 14) > until).sort()
  let failed = null
  for (const f of pending) {
    try {
      await pg.exec(readFileSync(join(dir, f), 'utf8'))
    } catch (e) {
      failed = `${f}: ${e.message}`
      break
    }
  }
  check(`pending migrations apply on real data (${pending.length})`, failed === null, failed ?? pending.map(f => f.slice(0, 14)).join(', '))
  for (const table of ['public.shops', 'public.print_jobs', 'public.billing_events']) {
    const n = (await pg.query(`select count(*)::int n from ${table}`)).rows[0].n
    check(`after migration: ${table} rows kept`, n === (t[table]?.length ?? 0), `${n}`)
  }
  const pay = (await pg.query(`select count(*) filter (where payment_status = 'unpaid')::int unpaid, count(*)::int total from public.print_jobs`)).rows[0]
  check('after migration: existing jobs default to unpaid', pay.unpaid === pay.total, `${pay.unpaid}/${pay.total}`)
  const health = (await pg.query(`select public.ops_health() h`)).rows[0].h
  check('after migration: ops_health() runs', typeof health === 'object', JSON.stringify({ overdue: health.overdue_files, billing_unprocessed: health.billing_unprocessed }))
  // UPI fix: the shop can now store a UPI ID (rolled back afterwards).
  await pg.exec('begin')
  try {
    await pg.query(`update public.shops set upi_vpa = 'test@okaxis' where id = (select id from public.shops limit 1)`)
    check('after migration: UPI ID can be saved', true)
  } catch (e) {
    check('after migration: UPI ID can be saved', false, e.message)
  }
  await pg.exec('rollback')
}

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`)
console.log(results.every(r => r.ok) ? 'RESTORE-DRILL: PASS' : 'RESTORE-DRILL: FAIL')
await pg.close()
