'use client'

import { useState, useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { AgentChatView } from '@/components/runs/AgentChatView'
import { useRunAgent } from '@/lib/api'
import type { AgentSummary } from '@/lib/types/session'

interface AgentChatTabsProps {
  agents: AgentSummary[]
  isLoading: boolean
  isActive?: boolean
  charter: string
  runId: string
}

export function AgentChatTabs({
  agents,
  isLoading,
  isActive = false,
  charter,
  runId,
}: AgentChatTabsProps): React.ReactElement {
  const defaultCname = agents.find((a) => a.role === 'coordinator')?.cname ?? agents[0]?.cname ?? null
  const [selectedCname, setSelectedCname] = useState<string | null>(defaultCname)
  const effectiveCname = selectedCname && agents.some((a) => a.cname === selectedCname) ? selectedCname : defaultCname

  // Controls state
  const [follow, setFollow] = useState(isActive)
  const [showThinking, setShowThinking] = useState(false)
  const [thinkingExpandedGlobal, setThinkingExpandedGlobal] = useState(true)
  const prevCountsRef = useRef<Record<string, number>>({})

  // Follow mode: auto-select leftmost agent whose messageCount increased
  useEffect(() => {
    if (!follow) return
    const prevCounts = prevCountsRef.current
    const changed = agents.find((a) => (a.messageCount ?? 0) > (prevCounts[a.cname] ?? 0))
    if (changed) setSelectedCname(changed.cname)
    prevCountsRef.current = Object.fromEntries(agents.map((a) => [a.cname, a.messageCount ?? 0]))
  }, [agents, follow])

  const { data: agentSession, isLoading: sessionLoading } = useRunAgent(charter, runId, effectiveCname, isActive)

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
      {/* Tab list */}
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-[oklch(0.22_0.010_250)] px-2 py-1">
        {agents.map((agent) => {
          const isSelected = agent.cname === effectiveCname
          const isCoordinator = agent.role === 'coordinator'
          return (
            <button
              key={agent.cname}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setSelectedCname(agent.cname)
                setFollow(false)
              }}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded text-sm transition-colors',
                isSelected
                  ? 'bg-[oklch(0.22_0.010_250)] text-[oklch(0.95_0.005_250)]'
                  : 'text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.80_0.005_250)] hover:bg-[oklch(0.18_0.010_250)]',
              )}
            >
              <span>{agent.cname}</span>
              <span
                data-role={agent.role}
                className={cn(
                  'text-xs px-1 py-0 rounded',
                  isCoordinator
                    ? 'bg-[oklch(0.65_0.20_250/0.20)] text-[oklch(0.65_0.20_250)]'
                    : 'bg-[oklch(0.18_0.010_250)] text-[oklch(0.45_0.010_250)]',
                )}
              >
                {agent.role}
              </span>
              {agent.messageCount > 0 && (
                <span className="text-xs tabular-nums text-[oklch(0.45_0.010_250)] bg-[oklch(0.18_0.010_250)] px-1.5 rounded-full">
                  {agent.messageCount}
                </span>
              )}
              {isActive && agent.messageCount > 0 && (
                <span
                  data-testid="agent-tab-pulse"
                  aria-hidden="true"
                  className="inline-block w-2 h-2 rounded-full bg-[oklch(0.65_0.20_250)] animate-pulse"
                />
              )}
            </button>
          )
        })}
      </div>

      {/* Controls row */}
      <div className="flex items-center gap-4 px-3 py-1.5 border-b border-[oklch(0.20_0.010_250)] text-xs text-[oklch(0.50_0.010_250)]">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => setFollow(e.target.checked)}
            aria-label="Follow"
          />
          Follow
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={showThinking}
            onChange={(e) => setShowThinking(e.target.checked)}
            aria-label="Show thinking"
          />
          Show thinking
        </label>
        {showThinking && (
          <button
            type="button"
            data-testid="expand-collapse-all"
            onClick={() => setThinkingExpandedGlobal((v) => !v)}
            className="hover:text-[oklch(0.75_0.010_250)]"
          >
            {thinkingExpandedGlobal ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>

      {/* Chat view */}
      <div className="mt-2">
        <AgentChatView
          key={effectiveCname ?? ''}
          session={agentSession ?? null}
          isLoading={sessionLoading}
          isActive={isActive}
          showThinking={showThinking}
          thinkingExpandedGlobal={thinkingExpandedGlobal}
        />
      </div>
    </div>
  )
}
