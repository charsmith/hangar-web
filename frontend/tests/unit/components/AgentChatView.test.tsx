/**
 * Tests for AgentChatView component
 * RED phase — component does not exist yet, all tests will fail.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

// Mock ChatMessage to keep tests focused on AgentChatView behavior
vi.mock('@/components/runs/ChatMessage', () => ({
  ChatMessage: () => <div data-testid="chat-message" />,
}))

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
})
