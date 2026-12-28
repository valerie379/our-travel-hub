import { describe, expect, it, vi } from 'vitest'
import { compareRev, planMerge, resolve, type Plan } from '../src/merge'
import { FileError, PasswordNeeded, readFile, writeFile } from '../src/file'
import { daysBetween, range } from '../src/dates'
import type { Data, Entry, Trip } from '../src/model'

const trip = (id: string, rev: Record<string, number>, x: Partial<Trip> = {}): Trip => ({
  id, rev, changedAt: '2027-01-01T10:00:00Z', changedBy: 'Test', deletedAt: null, name: 'Reise ' + id,
  start: '2027-02-10', end: '2027-02-20', status: 'planung', cover: 'meer', personIds: [], notes: '', ...x,
})
const data = (...trips: Trip[]): Data => ({ persons: [], trips, sections: [] })
function apply(local: Data, plan: Plan, device = 'x', choice: 'local' | 'incoming' = 'incoming'): Data {
  const m = new Map(local.trips.map((t) => [t.id, t]))
  for (const c of plan.conflicts) m.set(c.local.id, resolve(c, choice, device) as Trip)
  for (const w of plan.writes) m.set(w.entry.id, w.entry as Trip)
  return { ...local, trips: [...m.values()] }
}

describe('Abgleich', () => {
  it('vergleicht Änderungszähler', () => {
    expect(compareRev({ a: 1 }, { a: 1 })).toBe('gleich')
    expect(compareRev({ a: 2 }, { a: 1 })).toBe('neuer')
    expect(compareRev({ a: 1 }, { a: 1, b: 1 })).toBe('aelter')
    expect(compareRev({ a: 2 }, { a: 1, b: 1 })).toBe('parallel')
  })
  it('übernimmt Neues und legt beim zweiten Mal nichts doppelt an', () => {
    const inc = data(trip('1', { b: 1 }))
    const p = planMerge(data(), inc)
    expect(p.added).toBe(1)
    const p2 = planMerge(apply(data(), p), inc)
    expect([p2.added, p2.changed, p2.conflicts.length, p2.writes.length]).toEqual([0, 0, 0, 0])
  })
  it('überschreibt Neueres nicht durch eine alte Datei', () => {
    expect(planMerge(data(trip('1', { a: 2 }, { name: 'neu' })), data(trip('1', { a: 1 }))).writes).toEqual([])
  })
  it('fragt bei Änderungen auf beiden Geräten, danach sind beide gleich', () => {
    const a = data(trip('1', { a: 2 }, { name: 'A' }))
    const b = data(trip('1', { a: 1, b: 1 }, { name: 'B' }))
    const p = planMerge(a, b)
    expect(p.conflicts).toHaveLength(1)
    const merged = apply(a, p, 'a', 'local')
    const back = planMerge(b, merged)
    expect(back.conflicts).toHaveLength(0)
    expect(apply(b, back).trips).toEqual(merged.trips)
  })
  it('fragt, wenn ein Gerät löscht und das andere ändert', () => {
    const p = planMerge(data(trip('1', { a: 2 }, { deletedAt: '2027-01-02T00:00:00Z' })), data(trip('1', { a: 1, b: 1 }, { name: 'B' })))
    expect(p.conflicts).toHaveLength(1)
  })
  it('fragt nicht, wenn beide dasselbe geändert haben', () => {
    const p = planMerge(data(trip('1', { a: 2 })), data(trip('1', { a: 1, b: 1 })))
    expect(p.conflicts).toHaveLength(0)
    expect((p.writes[0]!.entry as Entry).rev).toEqual({ a: 2, b: 1 })
  })
  it('meldet getrennt angelegte gleiche Reisen', () => {
    expect(planMerge(data(trip('1', { a: 1 }, { name: 'Rom' })), data(trip('2', { b: 1 }, { name: 'rom ' }))).duplicates).toEqual(['rom '])
  })
})

describe('Austauschdatei', () => {
  const d = data(trip('1', { a: 1 }, { name: 'Küste & Größe 🚢' }))
  it('kommt unverändert zurück, mit und ohne Passwort', async () => {
    expect((await readFile(await writeFile(d, 'PC'))).data).toEqual(d)
    const locked = await writeFile(d, 'PC', 'geheim')
    expect(locked).not.toContain('Küste')
    expect((await readFile(locked, 'geheim')).data).toEqual(d)
    await expect(readFile(locked)).rejects.toBeInstanceOf(PasswordNeeded)
    await expect(readFile(locked, 'falsch')).rejects.toBeInstanceOf(FileError)
  })
  it('lehnt beschädigte, fremde und zu neue Dateien ab', async () => {
    const good = await writeFile(d, 'PC')
    for (const bad of ['', '{}', good.slice(0, -20), good.replace('Größe', 'Grösse'), good.replace('"version":1', '"version":2')])
      await expect(readFile(bad)).rejects.toBeInstanceOf(FileError)
  })
  it('lehnt Dateien mit fehlenden Bezügen ab', async () => {
    await expect(readFile(await writeFile(data(trip('1', { a: 1 }, { personIds: ['weg'] })), 'PC'))).rejects.toBeInstanceOf(FileError)
  })
})

describe('Datenbank', () => {
  it('sichert vor dem Abgleich, stellt wieder her und verliert dabei keine neueren Änderungen des anderen Geräts', async () => {
    // @ts-expect-error Das Paket liefert für diesen Pfad keine Typen mit.
    await import('fake-indexeddb/auto')
    vi.resetModules()
    const s = await import('../src/db')
    const { name: _name, ...base } = trip('vorlage', {})
    const id = await s.save('trips', { ...base, name: 'Eins' })
    const old = await s.readAll()
    await s.save('trips', { ...base, id, name: 'Zwei' })
    const newer = await s.readAll()
    await s.applyMerge(data(trip('neu', { b: 1 })), {})
    expect(await s.db.trips.count()).toBe(2)
    const snap = (await s.db.snapshots.toArray())[0]!
    expect(await s.openSnapshot(snap)).toEqual(newer)
    await s.replaceAll(old)
    expect((await s.db.trips.toArray()).map((t) => t.name)).toEqual(['Eins'])
    await s.save('trips', { ...base, id, name: 'Drei' })
    expect((await s.preview(newer)).conflicts).toHaveLength(1)
    await s.remove('trips', id)
    expect((await s.db.trips.get(id))!.deletedAt).toBeTruthy()
    await s.restore('trips', id)
    expect((await s.db.trips.get(id))!.deletedAt).toBeNull()
  })
  it('lehnt einen Abgleich mit offenen Widersprüchen ab, ohne etwas zu ändern', async () => {
    const s = await import('../src/db')
    const t = (await s.db.trips.toArray())[0]!
    const inc = data({ ...t, name: 'Anders', rev: { fremd: 1 } }, trip('zusatz', { b: 1 }))
    const before = await s.readAll()
    await expect(s.applyMerge(inc, {})).rejects.toThrow()
    expect(await s.readAll()).toEqual(before)
  })
})

it('rechnet Tage und Zeiträume', () => {
  expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2)
  expect(range('2027-02-10', '2027-02-13')).toBe('10. bis 13. Februar 2027')
  expect(range('2026-12-30', '2027-01-02')).toBe('30. Dezember 2026 bis 2. Januar 2027')
})
