import { z } from 'zod'
import { dataSchema, type Data } from './model'

export const FORMAT = 'our-travel-hub'
export const VERSION = 1
const ITERATIONS = 600_000

export class FileError extends Error {}
export class PasswordNeeded extends Error {}

const plainSchema = z.object({
  format: z.literal(FORMAT),
  version: z.number(),
  exportedAt: z.string(),
  device: z.string(),
  checksum: z.string(),
  data: z.unknown(),
})
const lockedSchema = z.object({
  format: z.literal(FORMAT),
  version: z.number(),
  locked: z.literal(true),
  iterations: z.number().int().min(1).max(5_000_000),
  salt: z.string(),
  iv: z.string(),
  content: z.string(),
})

export interface TravelFile { exportedAt: string; device: string; data: Data }

const enc = new TextEncoder()
function toB64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const sha = async (s: string) => toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))))

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, raw,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function writeFile(data: Data, device: string, password = ''): Promise<string> {
  const plain = JSON.stringify({
    format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), device,
    checksum: await sha(JSON.stringify(data)), data,
  })
  if (!password) return plain
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFrom(password, salt, ITERATIONS)
  const content = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain)))
  return JSON.stringify({
    format: FORMAT, version: VERSION, locked: true, iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv), content: toB64(content),
  })
}

export async function readFile(text: string, password = ''): Promise<TravelFile> {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new FileError('Die Datei ist beschädigt oder keine Datei aus Our Travel Hub.') }
  const head = z.object({ format: z.literal(FORMAT), version: z.number() }).safeParse(raw)
  if (!head.success) throw new FileError('Das ist keine Datei aus Our Travel Hub.')
  if (head.data.version > VERSION) throw new FileError('Die Datei stammt aus einer neueren App-Version. Bitte aktualisiert zuerst die App auf diesem Gerät.')
  const locked = lockedSchema.safeParse(raw)
  if (locked.success) {
    if (!password) throw new PasswordNeeded()
    let plain: string
    try {
      const l = locked.data
      const key = await keyFrom(password, fromB64(l.salt), l.iterations)
      plain = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(l.iv) }, key, fromB64(l.content)))
    } catch { throw new FileError('Das Passwort stimmt nicht, oder die Datei ist beschädigt.') }
    return readFile(plain)
  }
  const f = plainSchema.safeParse(raw)
  if (!f.success) throw new FileError('Die Datei ist unvollständig.')
  if ((await sha(JSON.stringify(f.data.data))) !== f.data.checksum) throw new FileError('Die Datei ist beschädigt oder wurde verändert.')
  const data = dataSchema.safeParse(f.data.data)
  if (!data.success) throw new FileError('Die Datei enthält Angaben, die diese App nicht lesen kann.')
  const trips = new Set(data.data.trips.map((t) => t.id))
  const people = new Set(data.data.persons.map((p) => p.id))
  if (data.data.sections.some((s) => !trips.has(s.tripId)) || data.data.trips.some((t) => t.personIds.some((p) => !people.has(p))))
    throw new FileError('In der Datei fehlen zusammengehörige Einträge.')
  return { exportedAt: f.data.exportedAt, device: f.data.device, data: data.data }
}
