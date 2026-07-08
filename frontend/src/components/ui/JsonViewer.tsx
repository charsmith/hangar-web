'use client'

import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface JsonViewerProps {
  data: unknown
  label?: string
  className?: string
  defaultExpanded?: boolean
}

export function JsonViewer({ data, label = 'JSON', className, defaultExpanded = false }: JsonViewerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)

  return (
    <div className={cn('rounded-[var(--radius-md)] border border-[oklch(0.25_0.010_250)] overflow-hidden', className)}>
      <button
        onClick={() => setExpanded((e) => !e)}
        className="w-full flex items-center gap-2 px-3 py-2 bg-[oklch(0.18_0.010_250)] hover:bg-[oklch(0.20_0.010_250)] transition-colors text-left"
      >
        <ChevronRight
          className={cn('w-4 h-4 text-[oklch(0.58_0.010_250)] transition-transform', expanded && 'rotate-90')}
        />
        <span className="text-xs font-mono text-[oklch(0.58_0.010_250)]">{label}</span>
      </button>
      {expanded && (
        <pre className="p-3 text-xs font-mono text-[oklch(0.80_0.005_250)] overflow-auto max-h-96 bg-[oklch(0.10_0.015_250)]">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </div>
  )
}
