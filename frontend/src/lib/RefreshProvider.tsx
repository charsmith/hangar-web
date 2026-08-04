'use client'
import { createContext, useContext, useEffect, useRef } from 'react'
import { useSWRConfig } from 'swr'
import { useStats } from './api'

const IDLE_MS = 30_000
const ACTIVE_MS = 5_000

// Only collection endpoints are refreshed here; per-run resources own their lifecycle polling.
const COLLECTION_KEY = /^\/api\/v0\/(?:stats|model-stats|runs|charters)(?:\?.*)?$/

interface RefreshContextValue {
  intervalMs: number
}

const RefreshContext = createContext<RefreshContextValue>({ intervalMs: IDLE_MS })

export function useRefreshInterval(): RefreshContextValue {
  return useContext(RefreshContext)
}

export function RefreshProvider({ children }: { children: React.ReactNode }) {
  const { mutate } = useSWRConfig()
  const { data: stats } = useStats()
  const isActive = (stats?.activeRuns ?? 0) > 0
  const intervalMs = isActive ? ACTIVE_MS : IDLE_MS
  const inFlight = useRef<Promise<unknown> | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    const tick = (): void => {
      if (!mounted.current || inFlight.current !== null) return
      const result = mutate(
        (key: unknown) =>
          typeof key === 'string' && COLLECTION_KEY.test(key),
        undefined,
        { revalidate: true, populateCache: false }
      )
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        const pending = Promise.resolve(result)
        inFlight.current = pending
        pending.then(
          () => { if (inFlight.current === pending) inFlight.current = null },
          () => { if (inFlight.current === pending) inFlight.current = null }
        )
      }
    }
    const id = setInterval(tick, intervalMs)
    return () => {
      mounted.current = false
      clearInterval(id)
    }
  }, [intervalMs, mutate])

  return (
    <RefreshContext.Provider value={{ intervalMs }}>
      {children}
    </RefreshContext.Provider>
  )
}
