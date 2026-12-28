import { useEffect, useRef, useState } from 'react'
import { applyMerge, db, getMeta, openSnapshot, preview, replaceAll } from '../db'
import { range, stamp } from '../dates'
import { FileError, PasswordNeeded, readFile, type TravelFile } from '../file'
import type { Choice, Conflict, Plan } from '../merge'
import { COVER_LABEL, KIND_LABEL, STATUS_LABEL, type Entry, type Section, type Trip } from '../model'
import { canUseFolder, chooseFolder, deliver, folderState, isApple, prepareFile, unlockFolder, type Ready } from '../platform'
import { Dialog } from './Dialog'
import { useLive } from './useLive'

const message = (e: unknown) => (e instanceof Error ? e.message : 'Das hat nicht geklappt.')
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

type Names = Map<string, string>
function describe(c: Conflict, e: Entry, names: Names): [string, string][] {
  if (e.deletedAt) return [['Zustand', 'Gelöscht']]
  if (c.table === 'trips') {
    const t = e as Trip
    return [['Name', t.name], ['Zeitraum', range(t.start, t.end)], ['Status', STATUS_LABEL[t.status]], ['Titelbild', COVER_LABEL[t.cover]], ['Mitreisende', t.personIds.map((p) => names.get(p) ?? 'Unbekannt').sort().join(', ') || 'niemand'], ['Notizen', t.notes || 'keine']]
  }
  if (c.table === 'sections') {
    const s = e as Section
    return [['Name', s.title], ['Art', KIND_LABEL[s.kind]], ['Zeitraum', range(s.start, s.end)], ['Notizen', s.notes || 'keine']]
  }
  return [['Name', (e as { name: string }).name]]
}
const nameOf = (e: Entry) => ('title' in e ? e.title : e.name)

function Version({ c, side, chosen, names, pick }: { c: Conflict; names: Names; side: Choice; chosen: boolean; pick: () => void }) {
  const e = c[side]
  const other = new Map(describe(c, c[side === 'local' ? 'incoming' : 'local'], names))
  return (
    <button type="button" className={chosen ? 'fassung gewaehlt' : 'fassung'} aria-pressed={chosen} onClick={pick}>
      <strong>{side === 'local' ? 'Auf diesem Gerät' : 'Aus der Datei'}</strong>
      <span className="klein">Geändert am {stamp(e.changedAt)}, {e.changedBy}</span>
      {describe(c, e, names).map(([k, v]) => <span key={k} className={other.get(k) === v ? '' : 'anders'}><span className="klein">{k}: </span>{v}</span>)}
      <span className="art">{chosen ? 'Ausgewählt' : 'Auswählen'}</span>
    </button>
  )
}

/** Datei öffnen, bei Bedarf nach dem Passwort fragen. */
export function FilePicker({ label, onFile, quiet }: { label: string; onFile: (f: TravelFile) => void; quiet?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState<string>()
  const [error, setError] = useState('')
  const open = async (t: string, password?: string) => {
    setError('')
    try { onFile(await readFile(t, password)); setText(undefined) } catch (e) {
      if (e instanceof PasswordNeeded) setText(t)
      else setError(e instanceof FileError ? e.message : 'Die Datei ließ sich nicht öffnen.')
    }
  }
  return (
    <>
      <input ref={input} type="file" hidden data-testid="datei" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await open(await f.text()) }} />
      <button type="button" className={quiet ? 'leise' : ''} onClick={() => input.current!.click()}>{label}</button>
      {error && !text && <p className="fehler" role="alert">{error}</p>}
      {text && <Dialog title="Passwort der Datei" onClose={() => setText(undefined)}>
        <form onSubmit={(e) => { e.preventDefault(); void open(text, String(new FormData(e.currentTarget).get('pw'))) }}>
          <label>Passwort<input name="pw" type="password" required autoComplete="off" /></label>
          {error && <p className="fehler" role="alert">{error}</p>}
          <div className="knoepfe"><button>Öffnen</button><button type="button" className="leise" onClick={() => setText(undefined)}>Abbrechen</button></div>
        </form></Dialog>}
    </>
  )
}

function Import() {
  const [file, setFile] = useState<TravelFile>()
  const [plan, setPlan] = useState<Plan>()
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const mine = useLive(() => db.persons.toArray())
  const names: Names = new Map([...(file?.data.persons ?? []), ...(mine ?? [])].map((p) => [p.id, p.name]))
  const open = async (f: TravelFile) => { setNote(''); setChoices({}); setPlan(await preview(f.data)); setFile(f) }
  if (!file || !plan) return <><FilePicker label="Austauschdatei öffnen" onFile={(f) => void open(f)} />{note && <p className="ok" role="status">{note}</p>}</>
  const openChoices = plan.conflicts.filter((c) => !choices[c.key]).length
  const apply = async () => {
    setBusy(true)
    try {
      await applyMerge(file.data, choices)
      setFile(undefined)
      setNote('Der Abgleich ist fertig. Erstellt jetzt unten eine neue Austauschdatei und öffnet sie auf dem anderen Gerät.')
    } catch (e) { setNote(message(e)); setFile(undefined) } finally { setBusy(false) }
  }
  return (
    <div className="vorschau">
      <p>Datei von „{file.device}“, erstellt am {stamp(file.exportedAt)}</p>
      <div className="zahlen">
        <div><b>{plan.added}</b>{plan.added === 1 ? 'neuer Eintrag' : 'neue Einträge'}</div><div><b>{plan.changed}</b>{plan.changed === 1 ? 'geänderter Eintrag' : 'geänderte Einträge'}</div>
        <div><b>{plan.deleted}</b>in den Papierkorb</div><div><b>{plan.conflicts.length}</b>{plan.conflicts.length === 1 ? 'Widerspruch' : 'Widersprüche'}</div>
      </div>
      {plan.duplicates.length > 0 && <p className="hinweis">Möglicher Doppeleintrag: {plan.duplicates.join(', ')}. Die Reise wurde auf beiden Geräten getrennt angelegt. Beide bleiben erhalten, löscht danach die überzählige.</p>}
      {plan.conflicts.map((c) => (
        <div key={c.key} className="widerspruch"><h3>Welche Fassung stimmt? {nameOf(c.local)}</h3>
          <div className="paar">{(['local', 'incoming'] as const).map((s) => <Version key={s} c={c} names={names} side={s} chosen={choices[c.key] === s} pick={() => setChoices({ ...choices, [c.key]: s })} />)}</div></div>
      ))}
      <p className="klein">Der bisherige Stand wird vorher automatisch gesichert.</p>
      <div className="knoepfe"><button disabled={busy || openChoices > 0} onClick={() => void apply()}>{openChoices > 0 ? `Noch ${count(openChoices, 'Entscheidung', 'Entscheidungen')} offen` : 'Abgleich übernehmen'}</button>
        <button className="leise" onClick={() => setFile(undefined)}>Abbrechen, nichts ändern</button></div>
    </div>
  )
}

function Export() {
  const [ready, setReady] = useState<Ready>()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form onSubmit={async (e) => {
      e.preventDefault()
      const f = new FormData(e.currentTarget)
      setNote('')
      if (f.get('pw') !== f.get('pw2')) return setNote('Die beiden Passwörter sind verschieden.')
      setBusy(true)
      try { setReady(await prepareFile(String(f.get('pw')))) } catch (x) { setNote(message(x)) } finally { setBusy(false) }
    }}>
      {!ready && <>
        <div className="paar"><label>Passwort (empfohlen)<input name="pw" type="password" autoComplete="new-password" /></label><label>Passwort wiederholen<input name="pw2" type="password" autoComplete="new-password" /></label></div>
        <p className="klein">Ohne das Passwort lässt sich die Datei nicht mehr öffnen. Bewahrt es getrennt vom Stick auf.</p>
        <button disabled={busy}>Austauschdatei erstellen</button></>}
      {ready && <div className="knoepfe"><button type="button" onClick={async () => {
        try {
          const r = await deliver(ready)
          setNote(r === 'abgebrochen' ? 'Noch nicht gesichert. Ihr könnt es gleich noch einmal versuchen.' : r === 'heruntergeladen' ? 'Die Datei liegt im Ordner „Downloads“.' : 'Die Datei ist gesichert.')
          if (r !== 'abgebrochen') setReady(undefined)
        } catch (x) { setNote(message(x)) }
      }}>{isApple ? 'In „Dateien“ sichern' : 'Datei speichern'}</button><button type="button" className="leise" onClick={() => setReady(undefined)}>Abbrechen</button></div>}
      {ready && isApple && <p className="klein">Tippt im Menü auf „In Dateien sichern“ und wählt den USB-Stick.</p>}
      {note && <p className="ok" role="status">{note}</p>}
    </form>
  )
}

function Folder() {
  const [state, setState] = useState<Awaited<ReturnType<typeof folderState>>>()
  const [error, setError] = useState('')
  const failed = useLive(async () => (await getMeta<string>('folderError')) ?? '')
  const load = async () => setState(await folderState())
  useEffect(() => { void load() }, [])
  const run = (f: () => Promise<unknown>) => async () => { setError(''); try { await f() } catch (e) { setError(message(e)) } await load() }
  if (!state) return null
  return (
    <>
      {state.state === 'keiner' && <><p>Wählt einmal einen Ordner. Danach legt die App dort an jedem Tag mit Änderungen eine Sicherung ab.</p><button className="leise" onClick={() => void run(chooseFolder)()}>Ordner wählen</button></>}
      {state.state === 'bereit' && <><p>Die App sichert automatisch in den Ordner „{state.name}“ und behält die letzten 30 Tage.</p><button className="leise" onClick={() => void run(chooseFolder)()}>Anderen Ordner wählen</button></>}
      {state.state === 'gesperrt' && <><p className="hinweis">Der Browser hat den Zugriff auf „{state.name}“ pausiert. Es wird gerade nicht automatisch gesichert.</p><button onClick={() => void run(unlockFolder)()}>Zugriff wieder erlauben</button></>}
      {(error || failed) && <p className="fehler" role="alert">Die letzte Sicherung in den Ordner hat nicht geklappt. {error || 'Bitte prüft, ob der Ordner noch vorhanden ist.'}</p>}
    </>
  )
}

function Restore() {
  const snaps = useLive(() => db.snapshots.orderBy('id').reverse().toArray())
  const [file, setFile] = useState<TravelFile>()
  const [note, setNote] = useState('')
  return (
    <>
      <FilePicker label="Sicherung aus Datei wiederherstellen" quiet onFile={setFile} />
      {snaps && snaps.length > 0 && <ul className="liste">{snaps.map((s) => <li key={s.id}><span>{stamp(s.createdAt)}<br /><span className="klein">{s.reason}</span></span>
        <button className="leise" onClick={async () => setFile({ exportedAt: s.createdAt, device: 'Diesem Gerät', data: await openSnapshot(s) })}>Ansehen</button></li>)}</ul>}
      {note && <p className="ok" role="status">{note}</p>}
      {file && <Dialog title="Diesen Stand wiederherstellen?" onClose={() => setFile(undefined)}>
        <p>Stand vom {stamp(file.exportedAt)} mit {count(file.data.trips.filter((t) => !t.deletedAt).length, 'Reise', 'Reisen')}. Er ersetzt alles, was jetzt auf diesem Gerät ist.</p>
        <p className="klein">Der jetzige Stand wird vorher gesichert. Beim nächsten Abgleich kommen neuere Änderungen vom anderen Gerät wieder dazu.</p>
        <div className="knoepfe"><button onClick={async () => { try { await replaceAll(file.data); setNote('Der Stand ist wiederhergestellt.') } catch (e) { setNote(message(e)) } setFile(undefined) }}>Wiederherstellen</button><button className="leise" onClick={() => setFile(undefined)}>Abbrechen</button></div>
      </Dialog>}
    </>
  )
}

export function SyncPage() {
  const m = useLive(async () => ({ sync: await getMeta<string>('lastSync'), backup: await getMeta<string>('lastBackup') }))
  return (
    <main className="block schmal">
      <h1>Geräte abgleichen</h1>
      <p>Letzter Abgleich: {m?.sync ? stamp(m.sync) : 'noch keiner'}. Letzte Sicherung: {m?.backup ? stamp(m.backup) : 'noch keine'}.</p>
      <h2>1. Datei vom anderen Gerät öffnen</h2><Import />
      <h2>2. Datei für das andere Gerät erstellen</h2><Export />
      {canUseFolder && <><h2>Automatische Sicherung</h2><Folder /></>}
      <h2>Früheren Stand wiederherstellen</h2><Restore />
    </main>
  )
}
