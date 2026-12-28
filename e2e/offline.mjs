// Prüft die gebaute App im echten Browser: Installation des Offline-Programms, Speichern, Austausch zwischen zwei Geräten.
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const shots = process.env.SHOTS ?? join(tmpdir(), 'oth-bilder')
mkdirSync(shots, { recursive: true })
let server = await preview({ preview: { port: 4173, strictPort: true } })
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
const problems = []
const outside = []

async function device(options = {}) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 1440, height: 900 }, ...options })
  await ctx.addInitScript(() => { delete window.showSaveFilePicker })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
  await page.goto(url)
  return { ctx, page }
}
const b = (p, name) => p.getByRole('button', { name, exact: true })
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10) }
async function section(p, kind, title, from, to) {
  await b(p, 'Abschnitt hinzufügen').click()
  await p.getByLabel('Art').selectOption({ label: kind })
  await p.getByLabel('Ort oder Name').fill(title)
  await p.getByLabel('Beginn').fill(day(from))
  await p.getByLabel('Ende').fill(day(to))
  await b(p, 'Speichern').click()
  await p.getByRole('dialog').waitFor({ state: 'detached' })
}
async function exportFile(p, password = '') {
  await p.goto(url + '#/abgleich')
  await p.getByLabel('Passwort (empfohlen)').fill(password)
  await p.getByLabel('Passwort wiederholen').fill(password)
  await b(p, 'Austauschdatei erstellen').click()
  const wait = p.waitForEvent('download')
  await b(p, 'Datei speichern').click()
  return (await wait).path()
}
const asUpload = (path) => ({ name: 'austausch.json', mimeType: 'application/json', buffer: readFileSync(path) })
async function rename(p, from, to) {
  await p.goto(url + '#/reisen')
  await p.getByRole('link', { name: new RegExp(from) }).click()
  await b(p, 'Reise bearbeiten').click()
  await p.getByLabel('Name der Reise').fill(to)
  await b(p, 'Speichern').click()
  await p.getByRole('heading', { level: 1, name: to }).waitFor()
}

// Gerät 1
const pc = await device()
const p = pc.page
await p.screenshot({ path: `${shots}/start.png` })
await p.getByLabel('Wer reist?').fill('Anna, Ben')
await b(p, 'Loslegen').click()
await b(p, 'Erste Reise anlegen').click()
await p.getByLabel('Name der Reise').fill('Rio und Kreuzfahrt')
await p.getByLabel('Beginn').fill(day(44))
await p.getByLabel('Ende').fill(day(58))
await p.getByLabel('Anna', { exact: true }).check()
await p.getByLabel('Ben', { exact: true }).check()
await p.getByLabel('Titelbild').selectOption('rio')
await p.screenshot({ path: `${shots}/formular.png` })
await b(p, 'Speichern').click()
await p.getByText('Reiseabschnitte').waitFor()
await section(p, 'Städtereise', 'Rio de Janeiro', 44, 47)
await section(p, 'Kreuzfahrt', 'Kreuzfahrt ab Rio', 47, 57)
await p.getByText('Wechsel am').waitFor()
await p.screenshot({ path: `${shots}/reise.png`, fullPage: true })

// Ohne Internet und ohne erreichbaren Server neu öffnen
await p.evaluate(() => navigator.serviceWorker.ready)
await p.waitForTimeout(500)
await server.close()
await pc.ctx.setOffline(true)
await p.close()
const q = await pc.ctx.newPage()
q.on('pageerror', (e) => problems.push(String(e)))
await q.goto(url)
await q.getByRole('heading', { level: 1, name: 'Rio und Kreuzfahrt' }).waitFor()
await q.getByText('Offline, alles verfügbar').waitFor()
assert.equal(await q.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)), true, 'Bilder fehlen offline')
assert.equal(await q.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').length > 0 }), true, 'Schriften fehlen offline')
await q.screenshot({ path: `${shots}/uebersicht.png`, fullPage: true })
await rename(q, 'Rio', 'Rio offline geändert')
const file1 = await exportFile(q, 'geheim')
await q.goto(url + '#/test')
await q.getByText('Ohne Internet geöffnet').waitFor()
await q.screenshot({ path: `${shots}/test.png`, fullPage: true })

// Gerät 2 übernimmt die Datei
server = await preview({ preview: { port: 4173, strictPort: true } })
await pc.ctx.setOffline(false)
const tab = await device({ viewport: { width: 820, height: 1180 }, hasTouch: true })
const t = tab.page
await t.getByTestId('datei').setInputFiles(asUpload(file1))
await t.getByRole('textbox', { name: 'Passwort' }).fill('geheim')
await b(t, 'Öffnen').click()
await t.getByRole('heading', { level: 1, name: 'Rio offline geändert' }).waitFor()
await t.screenshot({ path: `${shots}/tablet.png`, fullPage: true })

// Beide ändern dieselbe Reise
await rename(t, 'Rio', 'Fassung Tablet')
await rename(q, 'Rio', 'Fassung PC')
const file2 = await exportFile(t)
await q.goto(url + '#/abgleich')
await q.getByTestId('datei').first().setInputFiles(asUpload(file2))
await q.getByText('Welche Fassung stimmt?').waitFor()
assert.equal(await b(q, 'Noch 1 Entscheidung offen').isDisabled(), true)
await q.getByRole('button', { name: /Aus der Datei/ }).click()
await q.screenshot({ path: `${shots}/abgleich.png`, fullPage: true })
await b(q, 'Abgleich übernehmen').click()
await q.getByText('Der Abgleich ist fertig').waitFor()
await q.getByText('Vor dem Abgleich').waitFor()
await q.goto(url + '#/reisen')
await q.getByRole('heading', { name: 'Fassung Tablet' }).waitFor()

// Zurück zum Tablet: keine Widersprüche mehr
const file3 = await exportFile(q)
await t.getByTestId('datei').first().setInputFiles(asUpload(file3))
await t.getByText('Datei von').waitFor()
assert.equal(await t.getByText('Welche Fassung stimmt?').count(), 0)
await b(t, 'Abgleich übernehmen').click()

// Automatische Sicherung in einen Ordner. Der Ordner liegt hier im Browser, weil der Auswahldialog sich nicht fernsteuern lässt.
await q.goto(url + '#/abgleich')
await q.evaluate(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Sicherung', { create: true }) })
await b(q, 'Ordner wählen').click()
await q.getByText('Die App sichert automatisch').waitFor()
const folderFile = () => q.evaluate(async () => {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Sicherung')
  for await (const h of dir.values()) return (await h.getFile()).text()
})
assert.match(await folderFile(), /Fassung Tablet/)
await rename(q, 'Fassung', 'Nach der Sicherung')
await q.waitForTimeout(4000)
assert.match(await folderFile(), /Nach der Sicherung/)

// Stand vor dem Abgleich wiederherstellen
await q.goto(url + '#/abgleich')
await b(q, 'Ansehen').first().click()
await b(q, 'Wiederherstellen').click()
await q.getByText('Der Stand ist wiederhergestellt').waitFor()
await q.goto(url + '#/reisen')
await q.getByRole('heading', { name: 'Fassung PC' }).waitFor()

// Papierkorb
await q.getByRole('link', { name: /Fassung PC/ }).click()
await b(q, 'Reise in den Papierkorb legen').click()
await b(q, 'Wiederherstellen').click()
await q.getByRole('link', { name: /Fassung PC/ }).waitFor()

// Beschädigte Datei wird abgelehnt
await t.getByTestId('datei').first().setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(readFileSync(file3, 'utf8').slice(0, -30)) })
await t.getByText('beschädigt').waitFor()

// iPad im Safari-Tab zeigt nur die Installationsanleitung
const safari = await device({ viewport: { width: 820, height: 1180 }, userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/604.1' })
await safari.page.getByText('Zum Home-Bildschirm').waitFor()
await safari.page.screenshot({ path: `${shots}/ipad-anleitung.png` })

for (const x of [q, t]) assert.equal(await x.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Seite ist zu breit')
assert.deepEqual(outside, [], 'Die App hat fremde Adressen angefragt')
assert.deepEqual(problems, [], 'Fehler in der App')
await browser.close()
await server.close()
console.log('Alle Prüfungen bestanden. Bilder:', shots)
process.exit(0)
