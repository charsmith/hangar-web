'use client'
import { useState, useEffect, type ReactElement } from 'react'
import { formatDistanceToNow } from 'date-fns'

interface LiveRelativeTimeProps {
  ts: string
  className?: string
}

function safeFormatDistance(ts: string): string {
  const d = new Date(ts)
  return isNaN(d.getTime()) ? ts : formatDistanceToNow(d, { addSuffix: true })
}

export function LiveRelativeTime({ ts, className }: LiveRelativeTimeProps): ReactElement {
  const [label, setLabel] = useState<string>(() => safeFormatDistance(ts))

  useEffect(() => {
    const id = setInterval(() => {
      setLabel(safeFormatDistance(ts))
    }, 30_000)
    return () => clearInterval(id)
  }, [ts])

  return (
    <span suppressHydrationWarning className={className}>
      {label}
    </span>
  )
}

export default LiveRelativeTime
