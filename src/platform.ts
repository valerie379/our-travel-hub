import { exportText, getMeta, markSaved, readAll, setMeta, db } from './db'

export const isApple = /iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
export const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

interface Dir extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
}
interface FsWindow {
  showDirectoryPicker?: (o: object) => Promise<Dir>
  showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>
}
const fs = window as unknown as FsWindow
export const canUseFolder = !!fs.showDirectoryPicker

const pad = (n: number) => String(n).padStart(2, '0')
const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export interface Ready { file: File; lastChange: string | undefined }
export async function prepareFile(password: string): Promise<Ready> {
  const { text, lastChange } = await exportText(password)
  const d = new Date()
  const name = `our-travel-hub-${day(d)}-${pad(d.getHours())}${pad(d.getMinutes())}.json`
  return { file: new File([text], name, { type: 'application/json' }), lastChange }
}

const aborted = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** Muss direkt aus einem Fingertipp aufgerufen werden, sonst öffnet das iPad das Teilen-Menü nicht. */
export async function deliver({ file, lastChange }: Ready): Promise<'gesichert' | 'abgebrochen' | 'heruntergeladen'> {
  try {
    if (isApple && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] })
    } else if (fs.showSaveFilePicker) {
      const h = await fs.showSaveFilePicker({ suggestedName: file.name, types: [{ description: 'Our Travel Hub', accept: { 'application/json': ['.json'] } }] })
      const w = await h.createWritable()
      await w.write(file)
      await w.close()
    } else {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(file)
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
      await markSaved(lastChange)
      return 'heruntergeladen'
    }
  } catch (e) {
    if (aborted(e)) return 'abgebrochen'
    throw e
  }
  await markSaved(lastChange)
  return 'gesichert'
}

// Automatische Sicherung in einen Ordner (nur PC)
const NAME = /^our-travel-hub-sicherung-\d{4}-\d{2}-\d{2}\.json$/
const KEEP = 30

export async function chooseFolder(): Promise<boolean> {
  try {
    const dir = await fs.showDirectoryPicker!({ id: 'sicherung', mode: 'readwrite', startIn: 'documents' })
    await setMeta('folder', dir)
  } catch (e) {
    if (aborted(e)) return false
    throw e
  }
  await backupToFolder()
  return true
}
export type FolderState = 'keiner' | 'bereit' | 'gesperrt'
export async function folderState(): Promise<{ state: FolderState; name: string }> {
  const dir = await getMeta<Dir>('folder')
  if (!dir) return { state: 'keiner', name: '' }
  return { state: (await dir.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'bereit' : 'gesperrt', name: dir.name }
}
export async function unlockFolder(): Promise<void> {
  const dir = await getMeta<Dir>('folder')
  if (dir && (await dir.requestPermission({ mode: 'readwrite' })) === 'granted') await backupToFolder()
}

export async function backupToFolder(): Promise<boolean> {
  const dir = await getMeta<Dir>('folder')
  if (!dir || (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return false
  // Ein leerer Bestand darf nie eine gute Sicherung desselben Tages ersetzen.
  if ((await readAll()).trips.length === 0) return false
  const { text, lastChange } = await exportText()
  const h = await dir.getFileHandle(`our-travel-hub-sicherung-${day()}.json`, { create: true })
  const w = await h.createWritable()
  await w.write(text)
  await w.close()
  await markSaved(lastChange)
  await setMeta('folderError', '')
  const names: string[] = []
  for await (const n of dir.keys()) if (NAME.test(n)) names.push(n)
  for (const n of names.sort().slice(0, -KEEP)) await dir.removeEntry(n)
  return true
}

let timer: ReturnType<typeof setTimeout> | undefined
export function startAutoBackup(): void {
  const run = () => {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      if (!(await getMeta('unsavedSince'))) return
      await backupToFolder().catch((e: unknown) => setMeta('folderError', String(e)))
    }, 3000)
  }
  for (const t of [db.persons, db.trips, db.sections]) {
    t.hook('creating', run)
    t.hook('updating', run)
  }
  run()
}
