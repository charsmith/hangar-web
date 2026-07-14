'use client'
import { useState, useEffect, type ReactElement } from 'react'
import { formatDistanceToNow } from 'date-fns'

interface LiveRelativeTimeProps {
  ts: string
  className?: string
}

export function LiveRelativeTime({ ts, className }: LiveRelativeTimeProps): ReactElement {
  const [label, setLabel] = useState<string>(() =>
    formatDistanceToNow(new Date(ts), { addSuffix: true })
  )

  useEffect(() => {
    const id = setInterval(() => {
      setLabel(formatDistanceToNow(new Date(ts), { addSuffix: true }))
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
