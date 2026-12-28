import Dexie, { type EntityTable } from 'dexie'
import { TABLES, type Data, type Entry, type Person, type Section, type TableName, type Trip } from './model'
import { planMerge, resolve, type Choice, type Plan } from './merge'
import { readFile, writeFile } from './file'

export interface Snapshot { id: number; createdAt: string; reason: string; text: string }
interface Meta { key: string; value: unknown }

export const db = new Dexie('our-travel-hub') as Dexie & {
  persons: EntityTable<Person, 'id'>
  trips: EntityTable<Trip, 'id'>
  sections: EntityTable<Section, 'id'>
  snapshots: EntityTable<Snapshot, 'id'>
  meta: EntityTable<Meta, 'key'>
}
db.version(1).stores({ persons: 'id', trips: 'id', sections: 'id, tripId', snapshots: '++id', meta: 'key' })

const KEEP_SNAPSHOTS = 10
const all = [db.persons, db.trips, db.sections, db.snapshots, db.meta]
const table = (t: TableName) => db[t] as unknown as EntityTable<Entry, 'id'>

export const getMeta = async <T>(key: string) => (await db.meta.get(key))?.value as T | undefined
export const setMeta = (key: string, value: unknown) => db.meta.put({ key, value })

/** Einmal je Installation vergeben. Verlässt das Gerät nur als Zähler in der Austauschdatei. */
async function deviceId(): Promise<string> {
  const have = await getMeta<string>('deviceId')
  if (have) return have
  const id = 'g-' + crypto.randomUUID()
  await setMeta('deviceId', id)
  return id
}
export const deviceName = async () => (await getMeta<string>('deviceName')) ?? 'Dieses Gerät'

type Draft<T> = Omit<T, 'rev' | 'changedAt' | 'changedBy' | 'deletedAt' | 'id'> & { id?: string }

/** Legt an oder ändert. Der Änderungszähler wird in derselben Transaktion erhöht. */
interface Drafts { persons: Draft<Person>; trips: Draft<Trip>; sections: Draft<Section> }
export const save = <K extends TableName>(t: K, d: Drafts[K]): Promise<string> => touch(t, d.id ?? crypto.randomUUID(), d)
export const remove = (t: TableName, id: string) => touch(t, id, { deletedAt: new Date().toISOString() })
export const restore = (t: TableName, id: string) => touch(t, id, { deletedAt: null })

function touch(t: TableName, id: string, change: object): Promise<string> {
  return db.transaction('rw', all, async () => {
    const dev = await deviceId()
    const old = await table(t).get(id)
    const now = new Date().toISOString()
    await table(t).put({
      deletedAt: null, ...old, ...change, id,
      rev: { ...old?.rev, [dev]: (old?.rev[dev] ?? 0) + 1 }, changedAt: now, changedBy: await deviceName(),
    } as Entry)
    await setMeta('lastChange', now)
    if (!(await getMeta('unsavedSince'))) await setMeta('unsavedSince', now)
    return id
  })
}

/** Gleicher Name ergibt auf beiden Geräten dieselbe Kennung, damit niemand doppelt erscheint. */
export async function addPerson(name: string): Promise<string> {
  const clean = name.trim()
  const id = 'p-' + clean.toLocaleLowerCase('de')
  const have = await db.persons.get(id)
  if (have && !have.deletedAt && have.name !== clean) return save('persons', { name: clean })
  return touch('persons', id, { name: clean, deletedAt: null })
}

export async function readAll(): Promise<Data> {
  return db.transaction('r', db.persons, db.trips, db.sections, async () => ({
    persons: await db.persons.toArray(), trips: await db.trips.toArray(), sections: await db.sections.toArray(),
  }))
}

export async function exportText(password = ''): Promise<{ text: string; lastChange: string | undefined }> {
  const lastChange = await getMeta<string>('lastChange')
  return { text: await writeFile(await readAll(), await deviceName(), password), lastChange }
}

/** Nur wenn seit dem Erstellen der Datei nichts geändert wurde, gilt alles als gesichert. */
export const markSaved = (lastChange: string | undefined) =>
  db.transaction('rw', db.meta, async () => {
    await setMeta('lastBackup', new Date().toISOString())
    if ((await getMeta<string>('lastChange')) === lastChange) await db.meta.delete('unsavedSince')
  })

export async function snapshot(reason: string): Promise<void> {
  const { text } = await exportText()
  await db.transaction('rw', db.snapshots, async () => {
    await db.snapshots.add({ createdAt: new Date().toISOString(), reason, text } as Snapshot)
    const ids = await db.snapshots.orderBy('id').primaryKeys()
    await db.snapshots.bulkDelete(ids.slice(0, Math.max(0, ids.length - KEEP_SNAPSHOTS)))
  })
}

export const preview = async (incoming: Data): Promise<Plan> => planMerge(await readAll(), incoming)

/** Sichert den alten Stand und schreibt dann alles oder nichts. */
export async function applyMerge(incoming: Data, choices: Record<string, Choice>): Promise<Plan> {
  await snapshot('Vor dem Abgleich')
  return db.transaction('rw', all, async () => {
    const plan = planMerge(await readAll(), incoming)
    if (plan.conflicts.some((c) => !choices[c.key])) throw new Error('Die Daten haben sich inzwischen geändert. Bitte öffnet die Datei noch einmal.')
    const dev = await deviceId()
    for (const c of plan.conflicts) await table(c.table).put(resolve(c, choices[c.key]!, dev))
    for (const w of plan.writes) await table(w.table).put(w.entry)
    const now = new Date().toISOString()
    if (plan.writes.length || plan.conflicts.length) {
      await setMeta('lastChange', now)
      if (!(await getMeta('unsavedSince'))) await setMeta('unsavedSince', now)
    }
    await setMeta('lastSync', now)
    return plan
  })
}

/** Ersetzt den ganzen Bestand durch eine Sicherung. */
export async function replaceAll(data: Data): Promise<void> {
  await snapshot('Vor der Wiederherstellung')
  await db.transaction('rw', all, async () => {
    for (const t of TABLES) {
      await table(t).clear()
      await table(t).bulkPut(data[t] as Entry[])
    }
    // Neue Kennung: Sonst zählte dieses Gerät ab einem alten Stand weiter und seine Änderungen gälten anderswo als veraltet.
    await setMeta('deviceId', 'g-' + crypto.randomUUID())
    const now = new Date().toISOString()
    await setMeta('lastChange', now)
    if (!(await getMeta('unsavedSince'))) await setMeta('unsavedSince', now)
  })
}
export const openSnapshot = async (s: Snapshot) => (await readFile(s.text)).data
