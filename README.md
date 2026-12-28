# Our Travel Hub

Private Reiseverwaltung für PC und iPad. Die App läuft im Browser oder installiert und funktioniert ohne Internet.
Dieses Verzeichnis enthält nur das Programm. Reisedaten liegen ausschließlich auf den eigenen Geräten.

- `npm ci`, dann `npm run dev` startet die App zum Entwickeln.
- `npm run build` prüft und baut, `npm test` testet Abgleich, Austauschdatei und Datenbank.
- `npm run e2e` prüft die gebaute App im Browser, auch ohne Internet (`CHROME` nennt den Pfad zu Chrome).

Regeln:
- Keine Namen, Reisedaten oder Zugangsdaten in Code, Tests oder Commits.
- Die Internetadresse darf sich nicht ändern: Die Browser binden die gespeicherten Daten an sie.
- Neue Datenfelder brauchen eine neue Datenbankversion in `src/db.ts` und eine neue Dateiversion in `src/file.ts`, die alte Dateien weiterhin liest.
