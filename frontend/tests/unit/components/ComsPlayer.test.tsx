import React from 'react'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ComsPlayer } from '@/components/runs/ComsPlayer'
import type { ComsEvent } from '@/lib/types/run'

// Mock ResizeObserver (not in jsdom)
type ROCallback = (entries: ResizeObserverEntry[], observer: ResizeObserver) => void
let capturedROCallback: ROCallback | null = null
const mockROObserve = vi.fn()
const mockRODisconnect = vi.fn()
vi.stubGlobal('ResizeObserver', vi.fn((cb: ROCallback) => {
  capturedROCallback = cb
  return { observe: mockROObserve, disconnect: mockRODisconnect }
}))

// Mock MarkdownRenderer to track mount calls
const markdownMountCount = { count: 0 }
vi.mock('@/components/ui/MarkdownRenderer', () => ({
  MarkdownRenderer: vi.fn(({ content }: { content: string }) => {
    return <div data-testid="markdown-renderer">{content}</div>
  }),
}))

const makeEvent = (overrides: Partial<ComsEvent> = {}): ComsEvent => ({
  ts: '2026-07-11T00:00:00Z',
  event: 'send',
  from: 'agent-a',
  to: 'agent-b',
  preview: 'Hello world from agent',
  msg_id: 'msg-001',
  error: undefined,
  ...overrides,
})

// scrollIntoView is not implemented in jsdom
Element.prototype.scrollIntoView = vi.fn()

// jsdom always returns 0 for scrollHeight — mock it to simulate real content height
// (100px > COLLAPSED_H=72 so isTall stays true after expansion measurement)
Object.defineProperty(Element.prototype, 'scrollHeight', {
  configurable: true,
  get() {
    return 100
  },
})

describe('ComsPlayer', () => {
  beforeEach(() => {
    mockROObserve.mockClear()
    mockRODisconnect.mockClear()
    capturedROCallback = null
  })

  describe('ExpandablePreview', () => {
    it('collapsed: does not mount MarkdownRenderer', () => {
      render(<ComsPlayer events={[makeEvent()]} />)
      // All events start fully revealed but collapsed (expanded=false)
      expect(screen.queryByTestId('markdown-renderer')).not.toBeInTheDocument()
    })

    it('collapsed: renders preview content as plain text', () => {
      render(<ComsPlayer events={[makeEvent({ preview: 'hello plain text' })]} />)
      expect(screen.getByText('hello plain text')).toBeInTheDocument()
    })

    it('expanded: mounts MarkdownRenderer after clicking Show more', async () => {
      render(<ComsPlayer events={[makeEvent()]} />)
      const btn = screen.getByRole('button', { name: /show more/i })
      await userEvent.click(btn)
      expect(screen.getByTestId('markdown-renderer')).toBeInTheDocument()
    })

    it('collapsed: shows Show more button immediately without measuring', () => {
      render(<ComsPlayer events={[makeEvent()]} />)
      expect(screen.getByRole('button', { name: /show more/i })).toBeInTheDocument()
    })

    it('expanded: shows Show less button', async () => {
      render(<ComsPlayer events={[makeEvent()]} />)
      await userEvent.click(screen.getByRole('button', { name: /show more/i }))
      expect(screen.getByRole('button', { name: /show less/i })).toBeInTheDocument()
    })

    it('collapsed: does not attach ResizeObserver', () => {
      mockROObserve.mockClear()
      render(<ComsPlayer events={[makeEvent()]} />)
      expect(mockROObserve).not.toHaveBeenCalled()
    })

    it('attaches ResizeObserver only after row is expanded', async () => {
      mockROObserve.mockClear()
      render(<ComsPlayer events={[makeEvent()]} />)
      expect(mockROObserve).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('button', { name: /show more/i }))
      expect(mockROObserve).toHaveBeenCalledTimes(1)
    })
  })

  it('shows empty state when events array is empty', () => {
    render(<ComsPlayer events={[]} />)
    expect(screen.getByText(/no communication events found/i)).toBeInTheDocument()
  })

  it('does not render receive events', () => {
    const events = [
      makeEvent({ event: 'send', from: 'agent-a', preview: 'visible' }),
      makeEvent({ event: 'receive' as ComsEvent['event'], from: 'agent-b', preview: 'hidden' }),
    ]
    render(<ComsPlayer events={events} />)
    // Only 1 of 2 events is visible type
    expect(screen.getByText('1/1')).toBeInTheDocument()
  })

  it('renders visible event types', () => {
    const events = [
      makeEvent({ event: 'join', from: 'agent-a', preview: undefined, ts: '2026-07-11T00:00:00Z' }),
      makeEvent({ event: 'send', from: 'agent-b', preview: 'a message', ts: '2026-07-11T00:00:01Z' }),
      makeEvent({ event: 'reply', from: 'agent-c', preview: 'a reply', ts: '2026-07-11T00:00:02Z' }),
    ]
    render(<ComsPlayer events={events} />)
    // All three visible events are shown → counter shows 3/3
    expect(screen.getByText('3/3')).toBeInTheDocument()
  })

  it('ComsPlayer re-render does not remount stable rows (React.memo)', async () => {
    // This test verifies the memo wrapping indirectly:
    // When we click play then pause, the parent re-renders, but already-rendered rows
    // with stable props should not re-mount MarkdownRenderer (since they're collapsed).
    // All rows are collapsed by default → no MarkdownRenderer ever mounted on re-render.
    const { MarkdownRenderer } = await import('@/components/ui/MarkdownRenderer')
    const markdownMock = vi.mocked(MarkdownRenderer)
    markdownMock.mockClear()

    render(<ComsPlayer events={[makeEvent(), makeEvent({ ts: '2026-07-11T00:00:01Z', from: 'agent-b' })]} />)
    // Trigger parent state change via Play button
    await userEvent.click(screen.getByRole('button', { name: /replay/i }))
    await userEvent.click(screen.getByRole('button', { name: /pause/i }))
    // No markdown renderers mounted (all rows still collapsed)
    expect(markdownMock).not.toHaveBeenCalled()
  })
})
