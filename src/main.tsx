import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/bodoni-moda/opsz.css'
import '@fontsource-variable/figtree'
import './style.css'
import { App } from './App'
import { setMeta } from './db'
import { startAutoBackup } from './platform'

class Safety extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return <main className="block schmal"><h1>Da ist etwas schiefgegangen</h1><p>Eure gespeicherten Daten sind davon nicht betroffen. Bitte öffnet die App neu.</p><p className="klein">{this.state.error.message}</p><button onClick={() => location.reload()}>Neu öffnen</button></main>
  }
}
startAutoBackup()
if (!navigator.onLine) void setMeta('openedOffline', true)
createRoot(document.getElementById('root')!).render(<StrictMode><Safety><App /></Safety></StrictMode>)
