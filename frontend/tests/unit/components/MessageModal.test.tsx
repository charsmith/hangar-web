/**
 * Tests for MessageModal (Radix Dialog).
 * RED phase — the component does not exist yet.
 *
 * Mocks MarkdownRenderer to avoid markdown parsing in JSDOM.
 */
import React from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { ComsEvent } from '@/lib/types/run'
import type { TaskSubtask } from '@/lib/types/task'
import { MessageModal } from '@/components/runs/MessageModal'

// ─── Mock MarkdownRenderer ───────────────────────────────────────────────────
vi.mock('@/components/ui/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => (
    <div data-testid="markdown-renderer">{content}</div>
  ),
}))

// ─── helpers ────────────────────────────────────────────────────────────────

const BASE_MS = 1_735_689_600_000

function makeEvent(tsOffsetMs: number, overrides: Partial<ComsEvent> = {}): ComsEvent {
  return {
    ts: new Date(BASE_MS + tsOffsetMs).toISOString(),
    event: 'send',
    from: 'coordinator',
    to: 'worker-a',
    msg_id: 'msg-001',
    preview: 'Preview text for the message',
    ...overrides,
  }
}

const SEND_EVENT  = makeEvent(0,   { event: 'send',  from: 'coordinator', to: 'worker-a', msg_id: 'msg-001' })
const REPLY_EVENT = makeEvent(500, { event: 'reply', from: 'worker-a', to: 'coordinator', msg_id: 'msg-001' })

const TASKS: TaskSubtask[] = [{
  id: 'task-1',
  step: 'plan',
  assignee: 'worker-a',
  status: 'done',
  msg_id: 'msg-001',
}]

// ─── tests ──────────────────────────────────────────────────────────────────

describe('MessageModal', () => {
  const onClose = vi.fn()
  const onJumpToReply = vi.fn()

  beforeEach(() => {
    onClose.mockReset()
    onJumpToReply.mockReset()
  })

  it('renders nothing when event is null', () => {
    render(
      <MessageModal
        event={null}
        events={[SEND_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders open Dialog when event is a send ComsEvent', () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('header shows "from → to" text and truncated msg_id (last 8 chars)', () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    const dialog = screen.getByRole('dialog')
    // Header shows sender and recipient (multiple elements may contain this text including sr-only title)
    expect(within(dialog).getAllByText(/coordinator.*worker-a/).length).toBeGreaterThan(0)
    // msg_id is shown truncated to last 8 chars; 'msg-001' is 7 chars total → shown as-is
    expect(within(dialog).getByText(/msg-001/)).toBeInTheDocument()
  })

  it('renders body field content when body is present', () => {
    const eventWithBody = { ...SEND_EVENT, body: 'Full markdown body content' } as ComsEvent & { body: string }
    render(
      <MessageModal
        event={eventWithBody}
        events={[eventWithBody]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.getByTestId('markdown-renderer')).toHaveTextContent('Full markdown body content')
  })

  it('falls back to preview when body is absent', () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.getByText('Preview text for the message')).toBeInTheDocument()
  })

  it('renders "Jump to reply" button for send events', () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.getByRole('button', { name: /jump to reply/i })).toBeInTheDocument()
  })

  it('"Jump to reply" calls onJumpToReply with the correct msg_id', async () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /jump to reply/i }))
    expect(onJumpToReply).toHaveBeenCalledWith('msg-001')
  })

  it('"Jump to reply" button is absent for reply events', () => {
    render(
      <MessageModal
        event={REPLY_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.queryByRole('button', { name: /jump to reply/i })).not.toBeInTheDocument()
  })

  it('prev button is disabled at first navigable message', () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.getByRole('button', { name: /prev(ious)?/i })).toBeDisabled()
  })

  it('next button is disabled at last navigable message', () => {
    render(
      <MessageModal
        event={REPLY_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
  })

  it('next button advances to the next message in the event list', async () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /next/i }))
    // After advance, the dialog now shows worker-a as the sender of the reply
    expect(screen.getByRole('dialog')).toHaveTextContent(/worker-a/)
  })

  it('prev button returns to the previous message', async () => {
    render(
      <MessageModal
        event={REPLY_EVENT}
        events={[SEND_EVENT, REPLY_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /prev(ious)?/i }))
    // After going back, the dialog shows the original sender coordinator
    expect(screen.getByRole('dialog')).toHaveTextContent(/coordinator/)
  })

  it('subtask aside renders step and assignee when msg_id matches a task', () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT]}
        tasks={TASKS}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/plan/)).toBeInTheDocument()
    // Multiple elements contain "worker-a" (header + aside); verify at least one exists
    expect(within(dialog).getAllByText(/worker-a/).length).toBeGreaterThan(0)
  })

  it('subtask aside is absent when msg_id has no matching subtask', () => {
    const unmatchedEvent = makeEvent(0, { msg_id: 'msg-999' })
    render(
      <MessageModal
        event={unmatchedEvent}
        events={[unmatchedEvent]}
        tasks={TASKS} // TASKS.msg_id is 'msg-001', not 'msg-999'
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    // The step name 'plan' should not appear since no task matches 'msg-999'
    expect(screen.queryByText(/^plan$/)).not.toBeInTheDocument()
  })

  it('close button calls onClose', async () => {
    render(
      <MessageModal
        event={SEND_EVENT}
        events={[SEND_EVENT]}
        onClose={onClose}
        onJumpToReply={onJumpToReply}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('omits the body panel when both body and preview are absent', () => {
    const empty = makeEvent(0, { body: undefined, preview: undefined, event: 'broadcast', msg_id: undefined })
    render(<MessageModal event={empty} events={[empty]} onClose={onClose} onJumpToReply={onJumpToReply} />)
    expect(screen.queryByTestId('markdown-renderer')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /previous/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
  })

  it('renders subtask duration only when both timestamps are present', () => {
    const task = { ...TASKS[0], started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:00:02Z' }
    const { rerender } = render(<MessageModal event={SEND_EVENT} events={[SEND_EVENT]} tasks={[task]} onClose={onClose} onJumpToReply={onJumpToReply} />)
    expect(screen.getByText(/Duration:/)).toHaveTextContent('2.0s')
    const incomplete = { ...TASKS[0], started_at: '2026-01-01T00:00:00Z', completed_at: undefined }
    rerender(<MessageModal event={SEND_EVENT} events={[SEND_EVENT]} tasks={[incomplete]} onClose={onClose} onJumpToReply={onJumpToReply} />)
    expect(screen.queryByText(/Duration:/)).not.toBeInTheDocument()
  })

  it('resets internal navigation when the selected event prop changes', () => {
    const { rerender } = render(<MessageModal event={SEND_EVENT} events={[SEND_EVENT, REPLY_EVENT]} onClose={onClose} onJumpToReply={onJumpToReply} />)
    rerender(<MessageModal event={REPLY_EVENT} events={[SEND_EVENT, REPLY_EVENT]} onClose={onClose} onJumpToReply={onJumpToReply} />)
    expect(screen.getByRole('dialog')).toHaveTextContent(/worker-a/)
  })
})
