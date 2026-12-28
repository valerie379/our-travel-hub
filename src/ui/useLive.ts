import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'

/** Liest aus der lokalen Datenbank und aktualisiert sich bei jeder Änderung. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>()
  const [error, setError] = useState<unknown>()
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setValue, error: setError })
    return () => sub.unsubscribe()
  }, deps)
  if (error) throw error
  return value
}
