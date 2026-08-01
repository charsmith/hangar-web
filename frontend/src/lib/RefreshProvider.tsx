'use client'
import { createContext, useContext, useEffect } from 'react'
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

  useEffect(() => {
    const id = setInterval(() => {
      mutate(
        (key: unknown) =>
          typeof key === 'string' && COLLECTION_KEY.test(key),
        undefined,
        { revalidate: true, populateCache: false }
      )
    }, intervalMs)
    return () => clearInterval(id)
  }, [intervalMs, mutate])

  return (
    <RefreshContext.Provider value={{ intervalMs }}>
      {children}
    </RefreshContext.Provider>
  )
}
