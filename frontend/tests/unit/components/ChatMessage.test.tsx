/**
 * Tests for ChatMessage component
 * RED phase — component does not exist yet, all tests will fail.
 */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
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
    // New implementation: when showThinking=false, the entire thinking block is absent
    expect(document.querySelector('[aria-expanded]')).not.toBeInTheDocument()
  })

  it('thinking block IS open when showThinking=true', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Visible thoughts...' }],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />)
    // New implementation: uses a <button aria-expanded> instead of <details open>
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'true')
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

  // ─── ThinkingBlock aria-based tests (new implementation) ───────────────────

  const suppressedThinkingCases: Array<{
    label: string
    thinking: string
    showThinking: boolean
  }> = [
    {
      label: 'suppresses Thinking UI for empty content when showThinking=false',
      thinking: '',
      showThinking: false,
    },
    {
      label: 'suppresses Thinking UI for empty content when showThinking=true',
      thinking: '',
      showThinking: true,
    },
    {
      label: 'suppresses Thinking UI for whitespace-only content when showThinking=false',
      thinking: ' \t\n  ',
      showThinking: false,
    },
    {
      label: 'suppresses Thinking UI for whitespace-only content when showThinking=true',
      thinking: ' \t\n  ',
      showThinking: true,
    },
  ]

  it.each(suppressedThinkingCases)('$label', ({ thinking, showThinking }) => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking }],
      timestamp: 2000,
    }

    render(
      <ChatMessage
        message={message as ParsedMessage}
        showThinking={showThinking}
        thinkingExpandedGlobal={true}
      />
    )

    expect(screen.queryByText(/Thinking/i)).not.toBeInTheDocument()
    expect(document.querySelector('details')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /thinking/i })).not.toBeInTheDocument()
  })

  it('preserves exact substantive thinking content including surrounding whitespace', () => {
    const thinking = '\n  substantive reasoning  \t\n'
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking }],
      timestamp: 2000,
    }

    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )

    const button = screen.getByRole('button', { name: /thinking/i })
    const contentId = button.getAttribute('aria-controls')
    expect(contentId).not.toBeNull()
    const pre = document.getElementById(contentId ?? '')
    expect(pre?.tagName).toBe('PRE')
    expect(pre?.textContent).toBe(thinking)
  })

  it('thinking block wrapper is not rendered when showThinking=false', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Secret thoughts' }],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} showThinking={false} />)
    expect(document.querySelector('[aria-expanded]')).not.toBeInTheDocument()
  })

  it('thinking block toggle button has aria-expanded=true by default when showThinking=true and thinkingExpandedGlobal=true', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Expanded thoughts' }],
      timestamp: 2000,
    }
    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'true')
  })

  it('thinking block toggle button has aria-expanded=false when showThinking=true and thinkingExpandedGlobal=false', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Collapsed thoughts' }],
      timestamp: 2000,
    }
    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={false} />
    )
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'false')
  })

  it('thinking block toggle button has aria-expanded=false when collapsed', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Togglable thoughts' }],
      timestamp: 2000,
    }
    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )
    const button = screen.getByRole('button', { name: /thinking/i })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('thinking block content element is always in DOM; hidden attribute present when collapsed', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Always in DOM' }],
      timestamp: 2000,
    }
    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={false} />
    )
    const button = screen.getByRole('button', { name: /thinking/i })
    const contentId = button.getAttribute('aria-controls')
    expect(contentId).toBeTruthy()
    const preEl = document.getElementById(contentId!)
    expect(preEl).toBeInTheDocument()
    expect(preEl).toHaveAttribute('hidden')
  })

  it('thinking block closes (aria-expanded=false) when thinkingExpandedGlobal changes from true to false after mount', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Sync test' }],
      timestamp: 2000,
    }
    const { rerender } = render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'true')
    rerender(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={false} />
    )
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'false')
  })

  it('thinking block opens (aria-expanded=true) when thinkingExpandedGlobal changes from false to true after mount', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Re-open test' }],
      timestamp: 2000,
    }
    const { rerender } = render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={false} />
    )
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'false')
    rerender(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )
    expect(screen.getByRole('button', { name: /thinking/i })).toHaveAttribute('aria-expanded', 'true')
  })

  it('clicking thinking block toggle button flips aria-expanded independently of other blocks', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'First thought' },
        { type: 'thinking', thinking: 'Second thought' },
      ],
      timestamp: 2000,
    }
    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )
    const [first, second] = screen.getAllByRole('button', { name: /thinking/i })
    expect(first).toHaveAttribute('aria-expanded', 'true')
    expect(second).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(first)
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(second).toHaveAttribute('aria-expanded', 'true')
  })

  it('two thinking blocks in the same message can have different aria-expanded states after individual clicks', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Block A' },
        { type: 'thinking', thinking: 'Block B' },
      ],
      timestamp: 2000,
    }
    render(
      <ChatMessage message={message as ParsedMessage} showThinking={true} thinkingExpandedGlobal={true} />
    )
    const [first, second] = screen.getAllByRole('button', { name: /thinking/i })
    fireEvent.click(first)
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(second).toHaveAttribute('aria-expanded', 'true')
  })

  // ─── ToolCallPill inline preview tests ───────────────────────────────────────

  it('ToolCallPill: read tool shows path as inline preview text', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'tc-r1', name: 'read', arguments: { path: 'src/lib/utils.ts' } },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/src\/lib\/utils\.ts/)).toBeInTheDocument()
  })

  it('ToolCallPill: bash tool shows first 80 chars of command as inline text', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'tc-b1', name: 'bash', arguments: { command: 'ls -la /tmp' } },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/\$ ls -la \/tmp/)).toBeInTheDocument()
  })

  it('ToolCallPill: bash tool appends ellipsis when command is longer than 80 chars', () => {
    const longCmd = 'x'.repeat(100)
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'tc-b2', name: 'bash', arguments: { command: longCmd } },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    // The preview should be truncated with an ellipsis
    expect(document.body.textContent).toMatch(/…/)
  })

  it('ToolCallPill: write tool shows path as inline text', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'tc-w1', name: 'write', arguments: { path: 'frontend/src/App.tsx' } },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/frontend\/src\/App\.tsx/)).toBeInTheDocument()
  })

  it('ToolCallPill: edit tool shows path as inline text', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'tc-e1', name: 'edit', arguments: { path: 'frontend/src/types.ts' } },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/frontend\/src\/types\.ts/)).toBeInTheDocument()
  })

  it('ToolCallPill: unknown tool shows firstKey: truncatedValue as inline text', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        {
          type: 'toolCall',
          id: 'tc-u1',
          name: 'task_ledger_init',
          arguments: { task: 'Build something', steps: [] },
        },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    expect(screen.getByText(/task.*Build something/i)).toBeInTheDocument()
  })

  it('ToolCallPill: clicking expand button reveals full JSON args', () => {
    const message: ParsedAssistantMessage = {
      role: 'assistant',
      content: [
        {
          type: 'toolCall',
          id: 'tc-x1',
          name: 'bash',
          arguments: { command: 'ls -la', cwd: '/tmp' },
        },
      ],
      timestamp: 2000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    // Full JSON should NOT be visible before expanding
    expect(document.body.textContent).not.toMatch(/"command".*"ls -la"/s)
    // Find and click the expand/chevron button
    const chevronIcon = screen.getByTestId('icon-chevron-down')
    const expandBtn = chevronIcon.closest('button')
    expect(expandBtn).toBeInTheDocument()
    fireEvent.click(expandBtn!)
    // Full JSON should be visible after expanding
    expect(document.body.textContent).toMatch(/command/)
    expect(document.body.textContent).toMatch(/ls -la/)
  })

  // ─── ToolResultMessage expand/collapse tests ─────────────────────────────────

  it('ToolResultMessage: shows first 200 chars and show more button when content is longer than 200 chars', () => {
    const longText = 'A'.repeat(300)
    const message: ParsedToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'tc-lr1',
      toolName: 'read',
      content: [{ text: longText }],
      isError: false,
      timestamp: 3000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    // Show more button should be visible
    expect(screen.getByRole('button', { name: /show more/i })).toBeInTheDocument()
    // The full 300-char string should NOT be present; truncated version should be
    expect(document.body.textContent).toMatch(/…/)
    expect(document.body.textContent).not.toContain(longText)
  })

  it('ToolResultMessage: shows full text and no show more button when content is exactly 200 chars', () => {
    const exactText = 'B'.repeat(200)
    const message: ParsedToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'tc-lr2',
      toolName: 'read',
      content: [{ text: exactText }],
      isError: false,
      timestamp: 3000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    // No "show more" button since content is at the limit
    expect(screen.queryByRole('button', { name: /show more/i })).not.toBeInTheDocument()
    // Full text should be visible
    expect(document.body.textContent).toContain(exactText)
    // No ellipsis
    expect(document.body.textContent).not.toMatch(/…/)
  })

  it('ToolResultMessage: clicking show more reveals full text and button label becomes show less', () => {
    const longText = 'C'.repeat(300)
    const message: ParsedToolResultMessage = {
      role: 'toolResult',
      toolCallId: 'tc-lr3',
      toolName: 'read',
      content: [{ text: longText }],
      isError: false,
      timestamp: 3000,
    }
    render(<ChatMessage message={message as ParsedMessage} />)
    const showMoreBtn = screen.getByRole('button', { name: /show more/i })
    fireEvent.click(showMoreBtn)
    // Full text should now be visible
    expect(document.body.textContent).toContain(longText)
    // Button label should now be "show less"
    expect(screen.getByRole('button', { name: /show less/i })).toBeInTheDocument()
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
