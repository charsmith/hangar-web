'use client'
import { SWRConfig } from 'swr'
import { dequal } from 'dequal'

export function SWRProvider({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={{ revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false, compare: dequal }}>
      {children}
    </SWRConfig>
  )
}
