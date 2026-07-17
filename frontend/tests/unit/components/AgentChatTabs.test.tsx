/**
 * Tests for AgentChatTabs component
 * RED phase — component does not exist yet, all tests will fail.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

// Mock the SWR-based hook for agent session data
vi.mock('@/lib/api', () => ({
  useRunAgent: vi.fn().mockReturnValue({ data: null, isLoading: false }),
}))

// Mock AgentChatView since we're testing tab logic, not chat rendering
vi.mock('@/components/runs/AgentChatView', () => ({
  AgentChatView: ({ session }: { session: unknown }) => (
    <div data-testid="agent-chat-view">{session ? 'has-session' : 'no-session'}</div>
  ),
}))

import { AgentChatTabs } from '@/components/runs/AgentChatTabs'

// Minimal inline type for agent summaries passed as props
type AgentSummary = {
  cname: string
  agentName: string
  role: string
  model: string | null
  messageCount: number
}

function makeAgent(overrides: Partial<AgentSummary> & { cname: string }): AgentSummary {
  return {
    agentName: overrides.cname,
    role: 'specialist',
    model: null,
    messageCount: 0,
    ...overrides,
  }
}

describe('AgentChatTabs', () => {
  it('renders loading skeleton when isLoading=true and agents=[]', () => {
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={[]}
        isLoading={true}
        isActive={false}
      />
    )
    const skeleton = document.querySelector(
      '[data-testid="chat-tabs-skeleton"], .animate-pulse, [aria-busy="true"]'
    )
    expect(skeleton).toBeInTheDocument()
  })

  it('renders one tab button per agent (agents.length=3 → 3 tabs)', () => {
    const agents = [
      makeAgent({ cname: 'agent-1', role: 'specialist' }),
      makeAgent({ cname: 'agent-2', role: 'specialist' }),
      makeAgent({ cname: 'agent-3', role: 'specialist' }),
    ]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    // Each agent should have a tab button
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(3)
  })

  it('coordinator tab gets blue role badge (check for coordinator-specific class or blue color)', () => {
    const agents = [
      makeAgent({ cname: 'specialist-1', role: 'specialist' }),
      makeAgent({ cname: 'coordinator', role: 'coordinator' }),
    ]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    // The coordinator tab should have a distinguishing marker (badge, class, or label)
    // Look for coordinator-specific styling or badge
    const coordinatorBadge = document.querySelector(
      '[data-role="coordinator"], .text-blue, [class*="blue"], [class*="coordinator"]'
    )
    expect(coordinatorBadge).toBeInTheDocument()
  })

  it('default selected tab is the first coordinator when agents=[specialist, coordinator, specialist]', () => {
    const agents = [
      makeAgent({ cname: 'specialist-a', role: 'specialist' }),
      makeAgent({ cname: 'coord-bot', role: 'coordinator' }),
      makeAgent({ cname: 'specialist-b', role: 'specialist' }),
    ]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    // The coordinator tab should be the selected/active one by default
    const selectedTab = screen.getByRole('tab', { selected: true })
    expect(selectedTab.textContent).toMatch(/coord-bot/)
  })

  it('falls back to first agent when no coordinator present (agents=[specialist1, specialist2] → specialist1 active)', () => {
    const agents = [
      makeAgent({ cname: 'specialist-1', role: 'specialist' }),
      makeAgent({ cname: 'specialist-2', role: 'specialist' }),
    ]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    // The first tab (specialist-1) should be active since no coordinator exists
    const selectedTab = screen.getByRole('tab', { selected: true })
    expect(selectedTab.textContent).toMatch(/specialist-1/)
  })

  it('message count badge shows correct count (agent with messageCount=5 → "5" visible)', () => {
    const agents = [
      makeAgent({ cname: 'busy-agent', role: 'coordinator', messageCount: 5 }),
    ]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    // The message count badge should display "5"
    expect(screen.getByText('5')).toBeInTheDocument()
  })
})
