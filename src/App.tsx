import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { addPerson, applyMerge, db, getMeta, setMeta, snapshot } from './db'
import { daysBetween, today } from './dates'
import { isApple, isInstalled } from './platform'
import { AllTrips, Home, TripPage } from './ui/Trips'
import { CheckPage } from './ui/Check'
import { FilePicker, SyncPage } from './ui/Sync'
import { useLive } from './ui/useLive'

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => { setHash(location.hash); scrollTo(0, 0) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return hash.replace(/^#\/?/, '')
}
function useOnline() {
  const [on, set] = useState(navigator.onLine)
  useEffect(() => {
    const f = () => set(navigator.onLine)
    addEventListener('online', f)
    addEventListener('offline', f)
    return () => { removeEventListener('online', f); removeEventListener('offline', f) }
  }, [])
  return on
}
interface InstallEvent extends Event { prompt(): Promise<void> }

function Welcome() {
  const [error, setError] = useState('')
  const finish = async (name: string) => { await setMeta('deviceName', name); await setMeta('ready', true) }
  const suggested = isApple ? 'iPad' : 'PC'
  return (
    <main className="block schmal start"><h1>Our Travel Hub</h1><p>Alles, was ihr hier eintragt, bleibt auf diesem Gerät.</p>
      <h2>Neu beginnen</h2>
      <form onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const names = String(f.get('names')).split(',').map((s) => s.trim()).filter(Boolean)
        if (!names.length) return setError('Bitte tragt mindestens einen Namen ein.')
        await setMeta('deviceName', String(f.get('device')).trim() || suggested)
        for (const n of names) await addPerson(n)
        await setMeta('ready', true)
      }}>
        <label>Wer reist? Vornamen, durch Komma getrennt<input name="names" autoComplete="off" /></label>
        <label>Name dieses Geräts<input name="device" defaultValue={suggested} autoComplete="off" /></label>
        {error && <p className="fehler" role="alert">{error}</p>}<button>Loslegen</button>
      </form>
      <h2>Oder Daten übernehmen</h2><p>Habt ihr die App schon auf dem anderen Gerät? Dann öffnet hier dessen Austauschdatei.</p>
      <FilePicker label="Austauschdatei öffnen" quiet onFile={async (f) => { await applyMerge(f.data, {}); await finish(suggested) }} />
    </main>
  )
}

function InstallOnIpad() {
  return (
    <main className="block schmal start"><h1>Our Travel Hub installieren</h1><p>Die App läuft auf dem iPad über ihr eigenes Symbol. Nur so bleiben eure Daten zuverlässig gespeichert.</p>
      <ol className="schritte"><li>Tippt in Safari auf das Teilen-Symbol, das Quadrat mit dem Pfeil nach oben.</li><li>Wählt „Zum Home-Bildschirm“. Eventuell müsst ihr dafür auf „Mehr“ tippen.</li><li>Lasst „Als Web-App öffnen“ eingeschaltet und tippt auf „Hinzufügen“.</li><li>Schließt Safari und öffnet die App über das neue Symbol.</li></ol></main>
  )
}

const NAV: [string, string][] = [['', 'Übersicht'], ['reisen', 'Reisen'], ['abgleich', 'Abgleichen'], ['test', 'Gerätetest']]

export function App() {
  const hash = useHash()
  const online = useOnline()
  const [install, setInstall] = useState<InstallEvent>()
  const { needRefresh: [fresh], updateServiceWorker } = useRegisterSW()
  const m = useLive(async () => ({ ready: !!(await getMeta('ready')), unsaved: await getMeta<string>('unsavedSince'), trips: await db.trips.count() }))
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setInstall(e as InstallEvent) }
    addEventListener('beforeinstallprompt', f)
    return () => removeEventListener('beforeinstallprompt', f)
  }, [])
  useEffect(() => { if (m?.ready) void navigator.storage?.persist?.() }, [m?.ready])

  if (isApple && !isInstalled()) return <InstallOnIpad />
  if (!m) return null
  if (!m.ready) return <Welcome />
  const active = hash.startsWith('reise/') ? 'reisen' : hash
  const late = m.trips > 0 && m.unsaved && daysBetween(today(new Date(m.unsaved)), today()) >= 7
  return (
    <>
      <header><a className="marke-name" href="#/">Our Travel Hub</a>
        <nav aria-label="Hauptnavigation">{NAV.map(([h, t]) => <a key={h} href={`#/${h}`} aria-current={active === h ? 'page' : undefined}>{t}</a>)}</nav>
        <span className="netz">{online ? '' : 'Offline, alles verfügbar'}</span></header>
      {fresh && <div className="leiste">Eine neue Version ist bereit.<button className="leise" onClick={async () => { await snapshot('Vor dem Update'); await updateServiceWorker(true) }}>Jetzt aktualisieren</button></div>}
      {install && <div className="leiste">Installiert die App, damit sie ein eigenes Symbol bekommt.<button className="leise" onClick={async () => { await install.prompt(); setInstall(undefined) }}>Installieren</button></div>}
      {late && <div className="leiste warn">Seit mindestens sieben Tagen gibt es ungesicherte Änderungen.<a className="knopf leise" href="#/abgleich">Jetzt sichern</a></div>}
      {hash.startsWith('reise/') ? <TripPage key={hash} id={hash.slice(6)} /> : hash === 'reisen' ? <AllTrips /> : hash === 'abgleich' ? <SyncPage /> : hash === 'test' ? <CheckPage /> : <Home />}
    </>
  )
}
