import { TABLES, type Data, type Entry, type Rev, type TableName } from './model'

export type Order = 'gleich' | 'neuer' | 'aelter' | 'parallel'

/** Vergleicht a mit b: Hat a alles gesehen, was b kennt? */
export function compareRev(a: Rev, b: Rev): Order {
  let more = false
  let less = false
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = (a[k] ?? 0) - (b[k] ?? 0)
    if (d > 0) more = true
    if (d < 0) less = true
  }
  return more && less ? 'parallel' : more ? 'neuer' : less ? 'aelter' : 'gleich'
}

export function joinRev(a: Rev, b: Rev): Rev {
  const r: Rev = { ...a }
  for (const [k, v] of Object.entries(b)) r[k] = Math.max(r[k] ?? 0, v)
  return r
}

/** Inhalt ohne Verwaltungsangaben. Gelöscht zählt als Inhalt, der Zeitpunkt der Löschung nicht. */
function content(e: Entry): string {
  const { rev: _r, changedAt: _a, changedBy: _b, deletedAt, ...rest } = e
  return JSON.stringify([!!deletedAt, Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1))])
}
export const sameContent = (a: Entry, b: Entry) => content(a) === content(b)

export interface Conflict { key: string; table: TableName; local: Entry; incoming: Entry }
export interface Plan {
  added: number
  changed: number
  deleted: number
  conflicts: Conflict[]
  /** Reisen, die auf beiden Geräten getrennt angelegt wurden und vermutlich dieselbe Reise sind. */
  duplicates: string[]
  writes: { table: TableName; entry: Entry }[]
}
export type Choice = 'local' | 'incoming'

export function planMerge(local: Data, incoming: Data): Plan {
  const plan: Plan = { added: 0, changed: 0, deleted: 0, conflicts: [], duplicates: [], writes: [] }
  for (const table of TABLES) {
    const mine = new Map<string, Entry>((local[table] as Entry[]).map((e) => [e.id, e]))
    for (const inc of incoming[table] as Entry[]) {
      const loc = mine.get(inc.id)
      if (!loc) {
        plan.writes.push({ table, entry: inc })
        if (!inc.deletedAt) plan.added++
        continue
      }
      const order = compareRev(inc.rev, loc.rev)
      const same = sameContent(inc, loc)
      if (order === 'aelter' || (order === 'gleich' && same)) continue
      if (order === 'neuer') {
        plan.writes.push({ table, entry: inc })
        if (inc.deletedAt && !loc.deletedAt) plan.deleted++
        else if (!same) plan.changed++
        continue
      }
      if (same) plan.writes.push({ table, entry: { ...loc, rev: joinRev(loc.rev, inc.rev) } as Entry })
      else plan.conflicts.push({ key: `${table}:${inc.id}`, table, local: loc, incoming: inc })
    }
  }
  const norm = (s: string) => s.trim().toLocaleLowerCase('de')
  const known = new Set(local.trips.map((t) => t.id))
  for (const inc of incoming.trips) {
    if (inc.deletedAt || known.has(inc.id)) continue
    const twin = local.trips.find((t) => !t.deletedAt && t.start === inc.start && norm(t.name) === norm(inc.name))
    if (twin) plan.duplicates.push(inc.name)
  }
  return plan
}

/** Ergebnis einer Entscheidung. Es gilt danach auf beiden Geräten als neueste Fassung. */
export function resolve(c: Conflict, choice: Choice, device: string): Entry {
  const rev = joinRev(c.local.rev, c.incoming.rev)
  rev[device] = (rev[device] ?? 0) + 1
  return { ...(choice === 'local' ? c.local : c.incoming), rev } as Entry
}
