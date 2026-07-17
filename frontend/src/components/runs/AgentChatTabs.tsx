'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { AgentChatView } from '@/components/runs/AgentChatView'
import { useRunAgent } from '@/lib/api'
import type { AgentSummary } from '@/lib/types/session'

interface AgentChatTabsProps {
  agents: AgentSummary[]
  isLoading: boolean
  isActive?: boolean
  showThinking?: boolean
  charter: string
  runId: string
}

export function AgentChatTabs({
  agents,
  isLoading,
  isActive = false,
  showThinking = false,
  charter,
  runId,
}: AgentChatTabsProps): React.ReactElement {
  // Default to coordinator, or first agent
  const defaultCname =
    agents.find((a) => a.role === 'coordinator')?.cname ?? agents[0]?.cname ?? null

  const [selectedCname, setSelectedCname] = useState<string | null>(defaultCname)

  // Update selection if agents change and current selection is gone
  const effectiveCname =
    selectedCname && agents.some((a) => a.cname === selectedCname)
      ? selectedCname
      : defaultCname

  const { data: agentSession, isLoading: sessionLoading } = useRunAgent(
    charter,
    runId,
    effectiveCname,
    isActive
  )

  // Loading skeleton
  if (isLoading && agents.length === 0) {
    return (
      <div className="space-y-3 p-4" aria-busy="true" data-testid="chat-tabs-skeleton">
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-24" />
        </div>
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      {/* Tab bar */}
      <div
        role="tablist"
        className="flex flex-wrap gap-1 border-b border-[oklch(0.22_0.010_250)] px-2 py-1"
      >
        {agents.map((agent) => {
          const isSelected = agent.cname === effectiveCname
          const isCoordinator = agent.role === 'coordinator'
          return (
            <button
              key={agent.cname}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedCname(agent.cname)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded text-sm transition-colors',
                isSelected
                  ? 'bg-[oklch(0.22_0.010_250)] text-[oklch(0.95_0.005_250)]'
                  : 'text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.80_0.005_250)] hover:bg-[oklch(0.18_0.010_250)]'
              )}
            >
              <span>{agent.cname}</span>
              {/* Role badge */}
              <span
                data-role={agent.role}
                className={cn(
                  'text-xs px-1 py-0 rounded',
                  isCoordinator
                    ? 'bg-[oklch(0.65_0.20_250/0.20)] text-[oklch(0.65_0.20_250)]'
                    : 'bg-[oklch(0.18_0.010_250)] text-[oklch(0.45_0.010_250)]'
                )}
              >
                {agent.role}
              </span>
              {/* Message count */}
              {agent.messageCount > 0 && (
                <span className="text-xs tabular-nums text-[oklch(0.45_0.010_250)] bg-[oklch(0.18_0.010_250)] px-1.5 rounded-full">
                  {agent.messageCount}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Chat view for selected agent */}
      <div className="mt-2">
        <AgentChatView
          session={agentSession ?? null}
          isLoading={sessionLoading}
          isActive={isActive}
          showThinking={showThinking}
        />
      </div>
    </div>
  )
}
