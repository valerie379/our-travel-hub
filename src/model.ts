import { z } from 'zod'

// Zod prüft sonst, ob es Code zur Laufzeit erzeugen darf. Die Sicherheitsregel der App verbietet das ohnehin.
z.config({ jitless: true })

/** Änderungszähler je Gerät. Damit erkennt der Abgleich, wer was geändert hat, ohne sich auf Uhrzeiten zu verlassen. */
export type Rev = Record<string, number>

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const base = {
  id: z.string().min(1),
  rev: z.record(z.string(), z.number().int().positive()),
  changedAt: z.string(),
  changedBy: z.string(),
  deletedAt: z.string().nullable(),
}

export const personSchema = z.object({ ...base, name: z.string().min(1) })

export const STATUS = ['idee', 'planung', 'gebucht'] as const
export const COVERS = ['meer', 'stadt', 'berge', 'fjord', 'rio', 'abend'] as const
export const tripSchema = z.object({
  ...base,
  name: z.string().min(1),
  start: date,
  end: date,
  status: z.enum(STATUS),
  cover: z.enum(COVERS),
  personIds: z.array(z.string()),
  notes: z.string(),
})

export const KINDS = ['stadt', 'kreuzfahrt', 'rundreise', 'bade', 'anreise', 'rueckreise', 'sonstiges'] as const
export const sectionSchema = z.object({
  ...base,
  tripId: z.string(),
  kind: z.enum(KINDS),
  title: z.string().min(1),
  start: date,
  end: date,
  notes: z.string(),
})

export const dataSchema = z.object({
  persons: z.array(personSchema),
  trips: z.array(tripSchema),
  sections: z.array(sectionSchema),
})

export type Person = z.infer<typeof personSchema>
export type Trip = z.infer<typeof tripSchema>
export type Section = z.infer<typeof sectionSchema>
export type Data = z.infer<typeof dataSchema>
export type Entry = Person | Trip | Section

export const TABLES = ['persons', 'trips', 'sections'] as const
export type TableName = (typeof TABLES)[number]

export const STATUS_LABEL: Record<Trip['status'], string> = { idee: 'Idee', planung: 'In Planung', gebucht: 'Gebucht' }
export const COVER_LABEL: Record<Trip['cover'], string> = {
  meer: 'Mittelmeer', stadt: 'Bunte Stadt', berge: 'Berge', fjord: 'Fjord', rio: 'Tropische Bucht', abend: 'Stadt am Abend',
}
export const KIND_LABEL: Record<Section['kind'], string> = {
  stadt: 'Städtereise', kreuzfahrt: 'Kreuzfahrt', rundreise: 'Rundreise', bade: 'Badeurlaub',
  anreise: 'Anreise', rueckreise: 'Rückreise', sonstiges: 'Sonstiges',
}
