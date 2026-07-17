/**
 * Tests for ChatMessage component
 * RED phase — component does not exist yet, all tests will fail.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

// Mock MarkdownRenderer to render content as plain text
vi.mock('@/components/ui/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

// Mock lucide-react to avoid SVG issues
vi.mock('lucide-react', () => ({
  User: () => <span data-testid="icon-user" />,
  Bot: () => <span data-testid="icon-bot" />,
  Wrench: () => <span data-testid="icon-wrench" />,
  ChevronDown: () => <span data-testid="icon-chevron-down" />,
  AlertCircle: () => <span data-testid="icon-alert-circle" />,
  CheckCircle: () => <span data-testid="icon-check-circle" />,
  MessageSquare: () => <span data-testid="icon-message-square" />,
}))

import { ChatMessage } from '@/components/runs/ChatMessage'

// Type helpers — inline to avoid importing non-existent types module
type TextBlock = { type: 'text'; text: string }
type ThinkingBlock = { type: 'thinking'; thinking: string }
type ToolCallBlock = { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }
type ToolResultBlock = { text: string }

type ParsedUserMessage = {
  role: 'user'
  content: string | TextBlock[]
  timestamp: number
}
type ParsedAssistantMessage = {
  role: 'assistant'
  content: (TextBlock | ThinkingBlock | ToolCallBlock)[]
  model?: string
  stopReason?: string
  timestamp: number
}
type ParsedToolResultMessage = {
  role: 'toolResult'
  toolCallId: string
  toolName: string
  content: ToolResultBlock[]
  isError: boolean
  timestamp: number
}
type ParsedCustomMessage = {
  role: 'custom'
  customType: string
  content: string
  display: boolean
  details?: Record<string, unknown>
  timestamp: string
}
type ParsedMessage =
  | ParsedUserMessage
  | ParsedAssistantMessage
  | ParsedToolResultMessage
  | ParsedCustomMessage

describe('ChatMessage', () => {
  it('renders user message with USER label and text content', () => {
    const message: ParsedUserMessage = {
      role: 'user',
      content: 'Hello, this is a user message',
      timestamp: 1000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/user/i)).toBeInTheDocument()
    expect(screen.getByText('Hello, this is a user message')).toBeInTheDocument()
  })

  it('renders assistant message text block via MarkdownRenderer', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'text', text: 'I can help with that.' }],
      model: 'claude-opus-4-5',
      stopReason: 'end_turn',
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText('I can help with that.')).toBeInTheDocument()
  })

  it('renders thinking block as <details> with summary containing "Thinking"', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Let me reason through this...' }],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} showThinking={false} />)
    const details = document.querySelector('details')
    expect(details).toBeInTheDocument()
    const summary = details?.querySelector('summary')
    expect(summary?.textContent).toMatch(/thinking/i)
  })

  it('thinking block is NOT open when showThinking=false', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Hidden thoughts...' }],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} showThinking={false} />)
    const details = document.querySelector('details')
    expect(details).not.toHaveAttribute('open')
  })

  it('thinking block IS open when showThinking=true', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Visible thoughts...' }],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} showThinking={true} />)
    const details = document.querySelector('details')
    expect(details).toHaveAttribute('open')
  })

  it('renders toolCall pill with tool name', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        {
          type: 'toolCall',
          id: 'tc-123',
          name: 'bash',
          arguments: { command: 'ls -la' },
        },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/bash/)).toBeInTheDocument()
  })

  it('renders toolResult card with success indicator when isError=false', () => {
    const message: ParsedToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'tc-123',
      toolName: 'bash',
      content: [{ text: 'command executed successfully' }],
      isError: false,
      timestamp: 3000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/command executed successfully/)).toBeInTheDocument()
    // Success indicator (green/check) should be present, not error indicator
    // Check that the error icon is not rendered
    expect(screen.queryByTestId('icon-alert-circle')).not.toBeInTheDocument()
  })

  it('renders toolResult card with error indicator when isError=true', () => {
    const message: ParsedToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'tc-456',
      toolName: 'bash',
      content: [{ text: 'command failed: permission denied' }],
      isError: true,
      timestamp: 3000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/command failed/)).toBeInTheDocument()
    // Error indicator should be present
    expect(screen.getByTestId('icon-alert-circle')).toBeInTheDocument()
  })

  it('renders custom message with customType badge', () => {
    const message: ParsedCustomMessage = {
      role: 'custom',
      customType: 'agent_event',
      content: 'An agent event occurred',
      display: true,
      timestamp: '2026-01-01T00:00:04.000Z',
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/agent_event/i)).toBeInTheDocument()
  })

  it('renders custom message with "from" detail when details.from is present', () => {
    const message: ParsedCustomMessage = {
      role: 'custom',
      customType: 'status_update',
      content: 'Status changed',
      display: true,
      details: { from: 'coordinator' },
      timestamp: '2026-01-01T00:00:05.000Z',
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/coordinator/)).toBeInTheDocument()
  })
})
