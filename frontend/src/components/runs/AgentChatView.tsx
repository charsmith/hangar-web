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
}

export function AgentChatView({
  session,
  isLoading,
  isActive = false,
  showThinking = false,
}: AgentChatViewProps): React.ReactElement {
  const bottomRef = useRef<HTMLDivElement>(null)

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (session?.messages.length && bottomRef.current?.scrollIntoView) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [session?.messages.length])

  // Loading skeleton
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

  // Empty state
  if (!session || session.messages.length === 0) {
    return (
      <div className="p-6 text-sm text-[oklch(0.45_0.010_250)] text-center">
        No messages found.
      </div>
    )
  }

  return (
    <div className="relative">
      {/* Active indicator */}
      {isActive && (
        <div aria-live="polite" className="flex items-center gap-2 px-4 py-2 text-xs text-[oklch(0.58_0.010_250)]">
          <span className="inline-block w-2 h-2 rounded-full bg-[oklch(0.65_0.20_250)] animate-pulse" />
          <span>Live</span>
        </div>
      )}

      {/* Message list */}
      <div className="divide-y divide-[oklch(0.18_0.010_250)]">
        {session.messages.map((message, i) => (
          <ChatMessage
            key={i}
            message={message}
            showThinking={showThinking}
          />
        ))}
      </div>

      <div ref={bottomRef} />
    </div>
  )
}
