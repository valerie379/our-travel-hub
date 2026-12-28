import { useEffect, useState } from 'react'
import { getMeta, setMeta } from '../db'
import { isInstalled } from '../platform'
import { useLive } from './useLive'

export function CheckPage() {
  const m = useLive(async () => ({ name: await getMeta<string>('deviceName'), backup: await getMeta('lastBackup'), sync: await getMeta('lastSync'), offline: await getMeta('openedOffline') }))
  const [env, setEnv] = useState({ offline: false, safe: false, used: '' })
  useEffect(() => {
    void (async () => {
      const e = await navigator.storage?.estimate?.()
      setEnv({
        offline: !!(await navigator.serviceWorker?.getRegistration())?.active,
        safe: (await navigator.storage?.persisted?.()) ?? false,
        used: e?.usage ? `${(e.usage / 1_048_576).toFixed(1).replace('.', ',')} MB belegt` : '',
      })
    })()
  }, [])
  const rows: [string, boolean, string][] = [
    ['App ist installiert', isInstalled(), 'Über das Symbol öffnen, nicht im Browser'],
    ['Programm liegt vollständig auf dem Gerät', env.offline, 'Einmal mit Internet öffnen und kurz warten'],
    ['Ohne Internet geöffnet', !!m?.offline, 'Flugmodus einschalten, App ganz schließen und neu öffnen'],
    ['Speicher ist vor automatischem Löschen geschützt', env.safe, 'Entscheidet das Gerät selbst. Bleibt der Punkt offen, sind Sicherungen besonders wichtig'],
    ['Datei gesichert', !!m?.backup, 'Unter „Abgleichen“ eine Austauschdatei erstellen'],
    ['Mit dem anderen Gerät abgeglichen', !!m?.sync, 'Unter „Abgleichen“ die Datei des anderen Geräts öffnen'],
  ]
  return (
    <main className="block schmal"><h1>Gerätetest</h1><p>Diese Seite zeigt, ob alles Nötige auf diesem Gerät funktioniert. Sie gehört nur zur Testversion.</p>
      <ul className="liste">{rows.map(([t, ok, hint]) => <li key={t}><span><strong>{t}</strong>{!ok && <><br /><span className="klein">{hint}</span></>}</span><span className={ok ? 'marke gut' : 'marke offen'}>{ok ? 'Geht' : 'Offen'}</span></li>)}</ul>
      {env.used && <p className="klein">{env.used}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void setMeta('deviceName', String(new FormData(e.currentTarget).get('n')).trim() || 'Dieses Gerät') }}><label>Name dieses Geräts<input key={m?.name} name="n" defaultValue={m?.name} /></label><button className="leise">Namen speichern</button></form>
      <p className="klein">Version {__APP_VERSION__}</p></main>
  )
}
