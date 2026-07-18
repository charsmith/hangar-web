/**
 * Tests for AgentChatView component
 * RED phase — component does not exist yet, all tests will fail.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, beforeEach, afterEach, expect, it, vi } from 'vitest'

// Hoisted mock reference so it can be used both in vi.mock factory AND in assertions
const { mockChatMessage } = vi.hoisted(() => ({
  mockChatMessage: vi.fn(),
}))

// Mock ChatMessage — keep tests focused on AgentChatView behavior
vi.mock('@/components/runs/ChatMessage', () => ({
  ChatMessage: mockChatMessage,
}))

beforeEach(() => {
  // Default implementation returns the same testid so existing tests keep passing
  mockChatMessage.mockImplementation(() => <div data-testid="chat-message" />)
})

import { AgentChatView } from '@/components/runs/AgentChatView'

// Minimal inline type for test fixtures
type ParsedMessage = {
  role: 'user' | 'assistant' | 'toolResult' | 'custom'
  timestamp: number | string
  content: unknown
}

type AgentSession = {
  cname: string
  agentName: string
  role: string
  model: string | null
  messages: ParsedMessage[]
  entryCount: number
}

describe('AgentChatView', () => {
  it('renders skeleton cards when isLoading=true and session=null', () => {
    render(<AgentChatView session={null} isLoading={true} isActive={false} />)
    // Skeleton should be present while loading
    const skeleton = document.querySelector('[data-testid="chat-skeleton"], .animate-pulse, [aria-busy="true"]')
    expect(skeleton).toBeInTheDocument()
    // Should not render actual messages
    expect(screen.queryByTestId('chat-message')).not.toBeInTheDocument()
  })

  it('renders empty state "No messages found." when session has zero messages', () => {
    const session: AgentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: null,
      messages: [],
      entryCount: 0,
    }
    render(<AgentChatView session={session} isLoading={false} isActive={false} />)
    expect(screen.getByText(/no messages found/i)).toBeInTheDocument()
  })

  it('renders all messages when session has messages (2 messages → 2 chat-message elements)', () => {
    const session: AgentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: 'claude-opus-4-5',
      messages: [
        { role: 'user', content: 'Hello', timestamp: 1000 },
        { role: 'assistant', content: [{ type: 'text', text: 'Hi' }], timestamp: 2000 },
      ],
      entryCount: 2,
    }
    render(<AgentChatView session={session} isLoading={false} isActive={false} />)
    expect(screen.getAllByTestId('chat-message')).toHaveLength(2)
  })

  it('renders element with aria-live="polite" when isActive=true', () => {
    const session: AgentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: null,
      messages: [{ role: 'user', content: 'message', timestamp: 1000 }],
      entryCount: 1,
    }
    render(<AgentChatView session={session} isLoading={false} isActive={true} />)
    const liveRegion = document.querySelector('[aria-live="polite"]')
    expect(liveRegion).toBeInTheDocument()
  })

  it('does NOT render aria-live="polite" element when isActive=false', () => {
    const session: AgentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: null,
      messages: [{ role: 'user', content: 'message', timestamp: 1000 }],
      entryCount: 1,
    }
    render(<AgentChatView session={session} isLoading={false} isActive={false} />)
    const liveRegion = document.querySelector('[aria-live="polite"]')
    expect(liveRegion).not.toBeInTheDocument()
  })

  // ─── New UX improvement tests (RED — will FAIL until implementation) ────────────

  it('message list container has overflow-y-auto and flex-1 classes (contained scroll)', () => {
    const session: AgentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: null,
      messages: [{ role: 'user', content: 'Hello', timestamp: 1000 }],
      entryCount: 1,
    }
    render(<AgentChatView session={session} isLoading={false} isActive={false} />)
    // The scrollable message list container must have these classes for scroll containment
    const scrollContainer = document.querySelector('.overflow-y-auto.flex-1')
    expect(scrollContainer).toBeInTheDocument()
  })

  // ─── RED: scroll-to-bottom on mount (Tests 1, 2a, 2b, 3) ───────────────────

  describe('scroll-to-bottom behavior', () => {
    let scrollIntoViewMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
      scrollIntoViewMock = vi.fn()
      window.HTMLElement.prototype.scrollIntoView = scrollIntoViewMock
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('calls scrollIntoView with behavior="instant" on mount when session has messages', () => {
      const session: AgentSession = {
        cname: 'coordinator',
        agentName: 'my-coordinator',
        role: 'coordinator',
        model: null,
        messages: [{ role: 'user', content: 'Hello', timestamp: 1000 }],
        entryCount: 1,
      }
      render(<AgentChatView session={session} isLoading={false} isActive={false} />)
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: 'instant' })
    })

    it('does NOT call scrollIntoView on mount when session has zero messages', () => {
      const session: AgentSession = {
        cname: 'x',
        agentName: 'x',
        role: 'specialist',
        model: null,
        messages: [],
        entryCount: 0,
      }
      render(<AgentChatView session={session} isLoading={false} isActive={false} />)
      expect(scrollIntoViewMock).not.toHaveBeenCalledWith({ behavior: 'instant' })
    })

    it('does NOT call scrollIntoView on mount when session is null', () => {
      render(<AgentChatView session={null} isLoading={false} isActive={false} />)
      expect(scrollIntoViewMock).not.toHaveBeenCalledWith({ behavior: 'instant' })
    })

    it('calls scrollIntoView with behavior="smooth" when messages count increases after mount', () => {
      const sessionV1: AgentSession = {
        cname: 'coordinator',
        agentName: 'my-coordinator',
        role: 'coordinator',
        model: null,
        messages: [{ role: 'user', content: 'First', timestamp: 1000 }],
        entryCount: 1,
      }
      const sessionV2: AgentSession = {
        ...sessionV1,
        messages: [
          { role: 'user', content: 'First', timestamp: 1000 },
          { role: 'assistant', content: 'Second', timestamp: 2000 },
        ],
        entryCount: 2,
      }
      const { rerender } = render(
        <AgentChatView session={sessionV1} isLoading={false} isActive={false} />
      )
      scrollIntoViewMock.mockClear()
      rerender(<AgentChatView session={sessionV2} isLoading={false} isActive={false} />)
      const smoothCalls = scrollIntoViewMock.mock.calls.filter(
        ([arg]: [{ behavior: string }]) => arg?.behavior === 'smooth'
      )
      expect(smoothCalls.length).toBeGreaterThanOrEqual(1)
    })
  })

  it('passes thinkingExpandedGlobal prop to each ChatMessage element', () => {
    const session: AgentSession = {
      cname: 'coordinator',
      agentName: 'my-coordinator',
      role: 'coordinator',
      model: 'claude-opus-4-5',
      messages: [
        { role: 'user', content: 'First', timestamp: 1000 },
        { role: 'assistant', content: [{ type: 'text', text: 'Second' }], timestamp: 2000 },
      ],
      entryCount: 2,
    }
    render(
      <AgentChatView
        session={session}
        isLoading={false}
        isActive={false}
        thinkingExpandedGlobal={false}
      />
    )
    // Every ChatMessage call must have received thinkingExpandedGlobal=false
    expect(mockChatMessage).toHaveBeenCalledTimes(2)
    mockChatMessage.mock.calls.forEach(([props]: [Record<string, unknown>]) => {
      expect(props).toMatchObject({ thinkingExpandedGlobal: false })
    })
  })
})
