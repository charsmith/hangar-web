/**
 * Tests for AgentChatTabs component
 * RED phase — component does not exist yet, all tests will fail.
 */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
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
import { useRunAgent } from '@/lib/api'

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

  // ─── New UX improvement tests (RED — will FAIL until implementation) ────────────

  it('pulsing dot appears with aria-hidden=true when isActive=true and agent has messageCount > 0', () => {
    const agents = [makeAgent({ cname: 'active-agent', role: 'coordinator', messageCount: 3 })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={true}
      />
    )
    const pulseDot = screen.getByTestId('agent-tab-pulse')
    expect(pulseDot).toBeInTheDocument()
    expect(pulseDot).toHaveAttribute('aria-hidden', 'true')
  })

  it('no pulsing dot when isActive=false even if messageCount > 0', () => {
    const agents = [makeAgent({ cname: 'idle-agent', role: 'coordinator', messageCount: 3 })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    expect(screen.queryByTestId('agent-tab-pulse')).not.toBeInTheDocument()
  })

  it('Follow checkbox is present in the tab bar', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    expect(screen.getByRole('checkbox', { name: /follow/i })).toBeInTheDocument()
  })

  it('Follow checkbox is checked by default when isActive=true', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={true}
      />
    )
    expect(screen.getByRole('checkbox', { name: /follow/i })).toBeChecked()
  })

  it('Follow checkbox is unchecked by default when isActive=false', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    expect(screen.getByRole('checkbox', { name: /follow/i })).not.toBeChecked()
  })

  it('clicking a tab button unchecks the Follow checkbox', () => {
    const agents = [
      makeAgent({ cname: 'coord', role: 'coordinator' }),
      makeAgent({ cname: 'worker', role: 'specialist' }),
    ]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={true}
      />
    )
    // Follow starts checked because isActive=true
    const followCheckbox = screen.getByRole('checkbox', { name: /follow/i })
    expect(followCheckbox).toBeChecked()
    // Click the non-default (worker) tab
    const tabs = screen.getAllByRole('tab')
    const workerTab = tabs.find((t) => t.textContent?.includes('worker'))!
    fireEvent.click(workerTab)
    // Follow should now be unchecked
    expect(followCheckbox).not.toBeChecked()
  })

  it('Follow mode auto-selects leftmost agent whose messageCount increased on rerender', () => {
    const agentsV1 = [
      makeAgent({ cname: 'agent-a', role: 'specialist', messageCount: 0 }),
      makeAgent({ cname: 'agent-b', role: 'specialist', messageCount: 0 }),
    ]
    const { rerender } = render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agentsV1}
        isLoading={false}
        isActive={true}
      />
    )
    // With isActive=true, Follow is on; default tab is agent-a (first, no coordinator)
    const agentsV2 = [
      makeAgent({ cname: 'agent-a', role: 'specialist', messageCount: 5 }),
      makeAgent({ cname: 'agent-b', role: 'specialist', messageCount: 3 }),
    ]
    rerender(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agentsV2}
        isLoading={false}
        isActive={true}
      />
    )
    // Follow should have selected the leftmost tab with increased count (agent-a)
    const selectedTab = screen.getByRole('tab', { selected: true })
    expect(selectedTab.textContent).toMatch(/agent-a/)
  })

  it('Show thinking checkbox is present in the tab bar', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    expect(screen.getByRole('checkbox', { name: /show thinking/i })).toBeInTheDocument()
  })

  it('Expand/Collapse all button is NOT visible when Show thinking is unchecked', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    // Show thinking defaults to unchecked; expand/collapse all should not be present
    expect(screen.queryByTestId('expand-collapse-all')).not.toBeInTheDocument()
  })

  it('Collapse all button is visible after checking Show thinking', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /show thinking/i }))
    // After enabling Show thinking, expand/collapse all button appears
    // thinkingExpandedGlobal defaults true → initial label is "Collapse all"
    const btn = screen.getByTestId('expand-collapse-all')
    expect(btn).toBeInTheDocument()
    expect(btn.textContent).toMatch(/collapse all/i)
  })

  it('clicking Collapse all changes button label to Expand all', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /show thinking/i }))
    const btn = screen.getByTestId('expand-collapse-all')
    expect(btn.textContent).toMatch(/collapse all/i)
    fireEvent.click(btn)
    expect(btn.textContent).toMatch(/expand all/i)
  })

  it('clicking Expand all after collapsing restores button label to Collapse all', () => {
    const agents = [makeAgent({ cname: 'coord', role: 'coordinator' })]
    render(
      <AgentChatTabs
        charter="test"
        runId="run-1"
        agents={agents}
        isLoading={false}
        isActive={false}
      />
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /show thinking/i }))
    const btn = screen.getByTestId('expand-collapse-all')
    fireEvent.click(btn) // Collapse all → Expand all
    expect(btn.textContent).toMatch(/expand all/i)
    fireEvent.click(btn) // Expand all → Collapse all
    expect(btn.textContent).toMatch(/collapse all/i)
  })

  // ─── RED: key prop causes useRunAgent re-call with correct cname on tab switch ───

  it('calls useRunAgent with the newly selected agent cname after switching tabs', () => {
    const agents = [
      makeAgent({ cname: 'agent-x', role: 'coordinator' }),
      makeAgent({ cname: 'agent-y', role: 'specialist' }),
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
    // Clear initial mount calls so we only assert post-tab-switch behaviour
    vi.mocked(useRunAgent).mockClear()
    // Click the agent-y tab
    const tabs = screen.getAllByRole('tab')
    const agentYTab = tabs.find((t) => t.textContent?.includes('agent-y'))!
    fireEvent.click(agentYTab)
    // After switching, AgentChatView with key="agent-y" mounts fresh,
    // triggering useRunAgent('test', 'run-1', 'agent-y', false)
    expect(vi.mocked(useRunAgent)).toHaveBeenCalledWith('test', 'run-1', 'agent-y', false)
  })
})
