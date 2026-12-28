import { useState, type FormEvent } from 'react'
import { addPerson, remove, save } from '../db'
import { COVER_LABEL, COVERS, KIND_LABEL, KINDS, STATUS, STATUS_LABEL, type Person, type Section, type Trip } from '../model'
import { Dialog } from './Dialog'

function useSubmit(action: (f: FormData) => Promise<void>) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try { await action(new FormData(e.currentTarget)) } catch (x) {
      setError(x instanceof Error ? x.message : 'Das Speichern hat nicht geklappt.')
    } finally { setBusy(false) }
  }
  return { onSubmit, error, busy }
}
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
function dates(f: FormData) {
  const start = text(f, 'start')
  const end = text(f, 'end')
  if (end < start) throw new Error('Das Ende liegt vor dem Beginn. Bitte prüft die Daten.')
  return { start, end }
}
function required(f: FormData, k: string, message: string) {
  const v = text(f, k)
  if (!v) throw new Error(message)
  return v
}

export function TripForm({ trip, persons, onClose, onSaved }: { trip?: Trip; persons: Person[]; onClose: () => void; onSaved: (id: string) => void }) {
  const { onSubmit, error, busy } = useSubmit(async (f) => {
    const id = await save('trips', {
      ...(trip && { id: trip.id }),
      name: required(f, 'name', 'Bitte gebt der Reise einen Namen.'), ...dates(f),
      status: text(f, 'status') as Trip['status'], cover: text(f, 'cover') as Trip['cover'],
      personIds: f.getAll('person').map(String), notes: text(f, 'notes'),
    })
    onSaved(id)
  })
  return (
    <Dialog title={trip ? 'Reise bearbeiten' : 'Neue Reise'} onClose={onClose}>
      <form onSubmit={onSubmit}>
        <label>Name der Reise<input name="name" defaultValue={trip?.name} required autoComplete="off" /></label>
        <div className="paar">
          <label>Beginn<input type="date" name="start" defaultValue={trip?.start} required /></label>
          <label>Ende<input type="date" name="end" defaultValue={trip?.end} required /></label>
        </div>
        <fieldset><legend>Wer reist mit?</legend>
          {persons.map((p) => <label key={p.id} className="wahl"><input type="checkbox" name="person" value={p.id} defaultChecked={trip?.personIds.includes(p.id)} />{p.name}</label>)}
        </fieldset>
        <div className="paar">
          <label>Status<select name="status" defaultValue={trip?.status ?? 'planung'}>{STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
          <label>Titelbild<select name="cover" defaultValue={trip?.cover ?? 'meer'}>{COVERS.map((s) => <option key={s} value={s}>{COVER_LABEL[s]}</option>)}</select></label>
        </div>
        <label>Notizen<textarea name="notes" rows={4} defaultValue={trip?.notes} /></label>
        {error && <p className="fehler" role="alert">{error}</p>}
        <div className="knoepfe"><button disabled={busy}>Speichern</button><button type="button" className="leise" onClick={onClose}>Abbrechen</button></div>
      </form>
    </Dialog>
  )
}

export function SectionForm({ trip, section, start, onClose }: { trip: Trip; section?: Section; start: string; onClose: () => void }) {
  const { onSubmit, error, busy } = useSubmit(async (f) => {
    const d = dates(f)
    if (d.start < trip.start || d.end > trip.end) throw new Error('Der Abschnitt liegt außerhalb des Reisezeitraums. Passt den Abschnitt oder zuerst die Reise an.')
    await save('sections', {
      ...(section && { id: section.id }), tripId: trip.id, ...d,
      title: required(f, 'title', 'Bitte gebt dem Abschnitt einen Namen.'), kind: text(f, 'kind') as Section['kind'], notes: text(f, 'notes'),
    })
    onClose()
  })
  return (
    <Dialog title={section ? 'Abschnitt bearbeiten' : 'Neuer Abschnitt'} onClose={onClose}>
      <form onSubmit={onSubmit}>
        <label>Art<select name="kind" defaultValue={section?.kind ?? 'stadt'}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>
        <label>Ort oder Name<input name="title" defaultValue={section?.title} required autoComplete="off" /></label>
        <div className="paar">
          <label>Beginn<input type="date" name="start" defaultValue={section?.start ?? start} min={trip.start} max={trip.end} required /></label>
          <label>Ende<input type="date" name="end" defaultValue={section?.end} min={trip.start} max={trip.end} required /></label>
        </div>
        <label>Notizen<textarea name="notes" rows={4} defaultValue={section?.notes} /></label>
        {error && <p className="fehler" role="alert">{error}</p>}
        <div className="knoepfe"><button disabled={busy}>Speichern</button><button type="button" className="leise" onClick={onClose}>Abbrechen</button>
          {section && <button type="button" className="leise rot" onClick={async () => { await remove('sections', section.id); onClose() }}>In den Papierkorb</button>}</div>
      </form>
    </Dialog>
  )
}

export function PersonForm({ onClose }: { onClose: () => void }) {
  const { onSubmit, error, busy } = useSubmit(async (f) => {
    await addPerson(required(f, 'name', 'Bitte tragt einen Namen ein.'))
    onClose()
  })
  return (
    <Dialog title="Person hinzufügen" onClose={onClose}>
      <form onSubmit={onSubmit}>
        <label>Vorname<input name="name" required autoComplete="off" /></label>
        {error && <p className="fehler" role="alert">{error}</p>}
        <div className="knoepfe"><button disabled={busy}>Hinzufügen</button><button type="button" className="leise" onClick={onClose}>Abbrechen</button></div>
      </form>
    </Dialog>
  )
}
