const DAY = 86_400_000
const num = (d: string) => Date.parse(d + 'T00:00:00Z') / DAY

/** Heutiges Datum nach der Uhr des Geräts, nicht nach Weltzeit. */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}
export const daysBetween = (a: string, b: string) => num(b) - num(a)

const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('de-DE', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'))
export const longDate = (d: string) => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' })
export function range(a: string, b: string): string {
  if (a === b) return longDate(a)
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8))}. bis ${longDate(b)}`
  if (a.slice(0, 4) === b.slice(0, 4)) return `${fmt(a, { day: 'numeric', month: 'long' })} bis ${longDate(b)}`
  return `${longDate(a)} bis ${longDate(b)}`
}
export const nights = (n: number) => (n === 1 ? '1 Nacht' : `${n} Nächte`)
export const stamp = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
