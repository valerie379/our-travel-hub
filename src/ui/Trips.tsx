import { useState } from 'react'
import { db, remove, restore } from '../db'
import { daysBetween, longDate, nights, range, today } from '../dates'
import { KIND_LABEL, STATUS_LABEL, type Person, type Section, type Trip } from '../model'
import { PersonForm, SectionForm, TripForm } from './forms'
import { useLive } from './useLive'

const byStart = <T extends { start: string; end: string }>(a: T, b: T) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)
const image = (t: Trip) => `${import.meta.env.BASE_URL}bilder/${t.cover}.svg`

export function useTrips() {
  return useLive(async () => ({
    trips: (await db.trips.toArray()).sort(byStart),
    persons: (await db.persons.toArray()).filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name, 'de')),
    sections: (await db.sections.toArray()).filter((s) => !s.deletedAt).sort(byStart),
    goneSections: (await db.sections.toArray()).filter((s) => s.deletedAt).sort(byStart),
  }))
}
function who(t: Trip, persons: Person[]): string {
  const n = persons.filter((p) => t.personIds.includes(p.id)).map((p) => p.name)
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} und ${n.at(-1)}` : (n[0] ?? '')
}
const kinds = (t: Trip, sections: Section[]) =>
  [...new Set(sections.filter((s) => s.tripId === t.id && s.kind !== 'anreise' && s.kind !== 'rueckreise').map((s) => KIND_LABEL[s.kind]))].join(' und ')

function Card({ trip, persons, sections }: { trip: Trip; persons: Person[]; sections: Section[] }) {
  return (
    <a className="karte" href={`#/reise/${trip.id}`}>
      <img src={image(trip)} alt="" />
      <h3>{trip.name}</h3>
      <p>{range(trip.start, trip.end)}</p>
      <p className="klein">{[kinds(trip, sections), who(trip, persons)].filter(Boolean).join(', ')}</p>
      <span className="marke">{trip.end < today() ? 'Vergangen' : STATUS_LABEL[trip.status]}</span>
    </a>
  )
}

function countdown(t: Trip): string {
  const now = today()
  if (t.start <= now) return `Ihr seid unterwegs: Tag ${daysBetween(t.start, now) + 1} von ${daysBetween(t.start, t.end) + 1}`
  const d = daysBetween(now, t.start)
  return d === 1 ? 'Morgen geht es los' : `Nächste Reise: noch ${d} Tage`
}

export function Home() {
  const d = useTrips()
  const [adding, setAdding] = useState(false)
  if (!d) return null
  const live = d.trips.filter((t) => !t.deletedAt)
  const coming = live.filter((t) => t.end >= today())
  const next = coming[0]
  const past = live.filter((t) => t.end < today()).reverse().slice(0, 3)
  return (
    <main>
      {next ? (
        <section className="titelbild">
          <img src={image(next)} alt="" />
          <div><p className="gross">{countdown(next)}</p><h1>{next.name}</h1>
            <p>{range(next.start, next.end)}<br />{[kinds(next, d.sections), who(next, d.persons)].filter(Boolean).join(', ')}</p>
            <a className="knopf hell" href={`#/reise/${next.id}`}>Reise öffnen</a></div>
        </section>
      ) : (
        <section className="titelbild"><img src={`${import.meta.env.BASE_URL}bilder/meer.svg`} alt="" />
          <div><h1>Wohin geht es als Nächstes?</h1><button className="hell" onClick={() => setAdding(true)}>Erste Reise anlegen</button></div></section>
      )}
      {coming.length > 1 && <section className="block"><h2>Weitere Reisen</h2><div className="karten">{coming.slice(1).map((t) => <Card key={t.id} trip={t} {...d} />)}</div></section>}
      {past.length > 0 && <section className="block"><h2>Kürzlich vergangen</h2><div className="karten">{past.map((t) => <Card key={t.id} trip={t} {...d} />)}</div></section>}
      {adding && <TripForm persons={d.persons} onClose={() => setAdding(false)} onSaved={(id) => { location.hash = `#/reise/${id}` }} />}
    </main>
  )
}

export function AllTrips() {
  const d = useTrips()
  const [form, setForm] = useState<'reise' | 'person'>()
  if (!d) return null
  const live = d.trips.filter((t) => !t.deletedAt)
  const gone = d.trips.filter((t) => t.deletedAt)
  const coming = live.filter((t) => t.end >= today())
  const past = live.filter((t) => t.end < today()).reverse()
  return (
    <main className="block">
      <div className="kopfzeile"><h1>Alle Reisen</h1><div className="knoepfe"><button onClick={() => setForm('reise')}>Neue Reise anlegen</button><button className="leise" onClick={() => setForm('person')}>Person hinzufügen</button></div></div>
      {live.length === 0 && <p>Noch ist keine Reise eingetragen.</p>}
      {coming.length > 0 && <><h2>Kommende</h2><div className="karten">{coming.map((t) => <Card key={t.id} trip={t} {...d} />)}</div></>}
      {past.length > 0 && <><h2>Vergangene</h2><div className="karten">{past.map((t) => <Card key={t.id} trip={t} {...d} />)}</div></>}
      {gone.length > 0 && <><h2>Papierkorb</h2><ul className="liste">{gone.map((t) => <li key={t.id}><span><strong>{t.name}</strong><br /><span className="klein">{range(t.start, t.end)}</span></span><button className="leise" onClick={() => void restore('trips', t.id)}>Wiederherstellen</button></li>)}</ul></>}
      {form === 'reise' && <TripForm persons={d.persons} onClose={() => setForm(undefined)} onSaved={(id) => { location.hash = `#/reise/${id}` }} />}
      {form === 'person' && <PersonForm onClose={() => setForm(undefined)} />}
    </main>
  )
}

/** Prüft, ob zwei aufeinanderfolgende Abschnitte zusammenpassen. */
export function transition(a: Section, b: Section): { text: string; warn: boolean } {
  const gap = daysBetween(a.end, b.start)
  if (gap < 0) return { text: 'Diese beiden Abschnitte überschneiden sich. Bitte prüft die Daten.', warn: true }
  if (gap > 1) return { text: `Zwischen diesen Abschnitten sind ${gap - 1 === 1 ? 'noch 1 Tag' : `noch ${gap - 1} Tage`} nicht verplant.`, warn: true }
  return { text: `Wechsel am ${longDate(b.start)}`, warn: false }
}

export function TripPage({ id }: { id: string }) {
  const d = useTrips()
  const [edit, setEdit] = useState(false)
  const [section, setSection] = useState<Section | 'neu'>()
  if (!d) return null
  const trip = d.trips.find((t) => t.id === id)
  if (!trip || trip.deletedAt) return <main className="block"><h1>Diese Reise gibt es hier nicht</h1><p><a href="#/reisen">Zu allen Reisen</a></p></main>
  const parts = d.sections.filter((s) => s.tripId === id)
  const gone = d.goneSections.filter((s) => s.tripId === id)
  return (
    <main>
      <section className="titelbild flach"><img src={image(trip)} alt="" />
        <div><h1>{trip.name}</h1><p>{range(trip.start, trip.end)}<br />{who(trip, d.persons)}</p><button className="hell" onClick={() => setEdit(true)}>Reise bearbeiten</button></div></section>
      <section className="block">
        <div className="kopfzeile"><h2>Reiseabschnitte</h2><button onClick={() => setSection('neu')}>Abschnitt hinzufügen</button></div>
        {parts.length === 0 && <p>Teilt die Reise in Abschnitte, zum Beispiel erst eine Stadt und danach eine Kreuzfahrt.</p>}
        <ol className="abschnitte">
          {parts.map((s, i) => {
            const t = i > 0 ? transition(parts[i - 1]!, s) : undefined
            return (
              <li key={s.id}>
                {t && <p className={t.warn ? 'hinweis' : 'wechsel'}>{t.text}</p>}
                <button className="abschnitt" onClick={() => setSection(s)}>
                  <span className="art">{KIND_LABEL[s.kind]}</span><span className="name">{s.title}</span>
                  <span>{range(s.start, s.end)}{s.end > s.start && `, ${nights(daysBetween(s.start, s.end))}`}</span>
                  {s.notes && <span className="klein notiz">{s.notes}</span>}
                </button>
              </li>
            )
          })}
        </ol>
        {trip.notes && <><h2>Notizen</h2><p className="notiz">{trip.notes}</p></>}
        {gone.length > 0 && <><h2>Gelöschte Abschnitte</h2><ul className="liste">{gone.map((s) => <li key={s.id}><span><strong>{s.title}</strong><br /><span className="klein">{range(s.start, s.end)}</span></span><button className="leise" onClick={() => void restore('sections', s.id)}>Wiederherstellen</button></li>)}</ul></>}
        <button className="leise rot" onClick={async () => { await remove('trips', trip.id); location.hash = '#/reisen' }}>Reise in den Papierkorb legen</button>
      </section>
      {edit && <TripForm trip={trip} persons={d.persons} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {section && <SectionForm trip={trip} {...(section !== 'neu' && { section })} start={parts.at(-1)?.end ?? trip.start} onClose={() => setSection(undefined)} />}
    </main>
  )
}
