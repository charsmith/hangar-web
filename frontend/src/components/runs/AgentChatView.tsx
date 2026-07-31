'use client'

import { useEffect, useRef } from 'react'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { ChatMessage } from '@/components/runs/ChatMessage'
import type { AgentSession } from '@/lib/types/session'

interface AgentChatViewProps {
  session: AgentSession | null
  isLoading: boolean
  isActive?: boolean
  showThinking?: boolean
  thinkingExpandedGlobal?: boolean
}

export function AgentChatView({
  session,
  isLoading,
  isActive = false,
  showThinking = false,
  thinkingExpandedGlobal,
}: AgentChatViewProps): React.ReactElement {
  const bottomRef = useRef<HTMLDivElement>(null)
  const messageCount = session?.messages.length ?? 0

  useEffect(() => {
    if (messageCount > 0 && bottomRef.current?.scrollIntoView) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messageCount])

  // Scroll to bottom instantly on mount (e.g. after tab switch via key remount)
  // MUST be declared after the smooth-scroll effect: React fires effects in declaration
  // order on mount; this instant call fires last and wins over the smooth call above.
  // Mount-only by design; preserve instant scroll on tab remount.
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    if (messageCount > 0 && bottomRef.current?.scrollIntoView) {
      bottomRef.current.scrollIntoView({ behavior: 'instant' })
    }
  }, [])
  /* eslint-enable react-hooks/exhaustive-deps */

  if (isLoading && !session) {
    return (
      <div className="space-y-3 p-4" aria-busy="true" data-testid="chat-skeleton">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-8 w-2/3" />
      </div>
    )
  }

  if (!session || session.messages.length === 0) {
    return (
      <div className="p-6 text-sm text-[oklch(0.45_0.010_250)] text-center">No messages found.</div>
    )
  }

  return (
    <div className="flex flex-col" style={{ height: 'calc(100vh - 180px)' }}>
      {isActive && (
        <div aria-live="polite" className="flex items-center gap-2 px-4 py-2 text-xs text-[oklch(0.58_0.010_250)] flex-shrink-0">
          <span className="inline-block w-2 h-2 rounded-full bg-[oklch(0.65_0.20_250)] animate-pulse" />
          <span>Live</span>
        </div>
      )}
      <div className="overflow-y-auto flex-1 divide-y divide-[oklch(0.18_0.010_250)]">
        {session.messages.map((message, i) => (
          <ChatMessage
            key={i}
            message={message}
            showThinking={showThinking}
            thinkingExpandedGlobal={thinkingExpandedGlobal}
          />
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
