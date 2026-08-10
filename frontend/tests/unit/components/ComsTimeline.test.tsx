/**
 * Tests for ComsTimeline SVG component.
 * RED phase — the component does not exist yet.
 */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeAll } from 'vitest'
import type { ComsEvent } from '@/lib/types/run'
import type { TaskSubtask } from '@/lib/types/task'
import { ComsTimeline } from '@/components/runs/ComsTimeline'

// ─── Mock ResizeObserver (not in JSDOM) ─────────────────────────────────────
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', vi.fn(() => ({
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  })))
})

// ─── helpers ────────────────────────────────────────────────────────────────

const BASE_MS = 1_735_689_600_000 // 2026-01-01T00:00:00.000Z

function makeEvent(tsOffsetMs: number, overrides: Partial<ComsEvent> = {}): ComsEvent {
  return {
    ts: new Date(BASE_MS + tsOffsetMs).toISOString(),
    event: 'send',
    from: 'coordinator',
    ...overrides,
  }
}

// Shared fixture — a small but representative event set
const SEND_M1 = makeEvent(0, { event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'msg-001' })
const JOIN_A   = makeEvent(100, { event: 'join', from: 'worker-a' })
const JOIN_B   = makeEvent(200, { event: 'join', from: 'worker-b' })
const RECV_M1  = makeEvent(300, { event: 'receive', from: 'worker-a', msg_id: 'msg-001' })
const REPLY_M1 = makeEvent(800, { event: 'reply', from: 'worker-a', msg_id: 'msg-001' })

const BASIC_EVENTS: ComsEvent[] = [SEND_M1, JOIN_A, JOIN_B, RECV_M1, REPLY_M1]

// ─── tests ──────────────────────────────────────────────────────────────────

describe('ComsTimeline', () => {
  it('renders an SVG element', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    expect(document.querySelector('svg')).toBeInTheDocument()
  })

  it('SVG root has aria-label "Agent communication timeline"', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    expect(document.querySelector('svg')).toHaveAttribute('aria-label', 'Agent communication timeline')
  })

  it('renders data-testid="coms-timeline" on container div', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    expect(screen.getByTestId('coms-timeline')).toBeInTheDocument()
  })

  it('renders agent name label text for each unique agent', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    expect(screen.getByText('coordinator')).toBeInTheDocument()
    expect(screen.getByText('worker-a')).toBeInTheDocument()
    expect(screen.getByText('worker-b')).toBeInTheDocument()
  })

  it('renders join marker circles for join events', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    const joinMarkers = document.querySelectorAll('[data-kind="join"]')
    expect(joinMarkers.length).toBeGreaterThanOrEqual(2) // JOIN_A and JOIN_B
  })

  it('renders activity block rect for matched receive→reply pair', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    const blocks = document.querySelectorAll('[data-kind="block"]')
    expect(blocks.length).toBeGreaterThanOrEqual(1)
  })

  it('activity block has role="button" and aria-label', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    const block = document.querySelector('[data-kind="block"][data-msg-id="msg-001"]')
    expect(block).not.toBeNull()
    expect(block).toHaveAttribute('role', 'button')
    expect(block?.getAttribute('aria-label')).toBeTruthy()
  })

  it('activity block fires onEventClick on mouse click', async () => {
    const onEventClick = vi.fn()
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={onEventClick} />)
    const block = document.querySelector('[data-kind="block"][data-msg-id="msg-001"]')
    expect(block).not.toBeNull()
    await userEvent.click(block as Element)
    expect(onEventClick).toHaveBeenCalledTimes(1)
  })

  it('activity block fires onEventClick on Enter key', () => {
    const onEventClick = vi.fn()
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={onEventClick} />)
    const block = document.querySelector('[data-kind="block"][data-msg-id="msg-001"]')
    expect(block).not.toBeNull()
    fireEvent.keyDown(block as Element, { key: 'Enter', code: 'Enter' })
    expect(onEventClick).toHaveBeenCalledTimes(1)
  })

  it('activity block fires onEventClick on Space key', () => {
    const onEventClick = vi.fn()
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={onEventClick} />)
    const block = document.querySelector('[data-kind="block"][data-msg-id="msg-001"]')
    expect(block).not.toBeNull()
    fireEvent.keyDown(block as Element, { key: ' ', code: 'Space' })
    expect(onEventClick).toHaveBeenCalledTimes(1)
  })

  it('renders message lines for send→receive pairs', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    const lines = document.querySelectorAll('[data-kind="message-line"]')
    expect(lines.length).toBeGreaterThanOrEqual(1)
  })

  it('no suspend band when no suspend events', () => {
    render(<ComsTimeline events={BASIC_EVENTS} onEventClick={vi.fn()} />)
    expect(document.querySelectorAll('[data-kind="suspend-band"]')).toHaveLength(0)
  })

  // C1: suspend band renders rotated text label with duration
  it('suspend band renders rotated text label with duration', () => {
    const T = BASE_MS
    const events: ComsEvent[] = [
      makeEvent(0),
      makeEvent(1_000, { event: 'suspend' as ComsEvent['event'], from: 'coordinator' }),
      makeEvent(61_000, { event: 'resume' as ComsEvent['event'], from: 'coordinator' }),
      makeEvent(62_000),
    ]
    render(<ComsTimeline events={events} onEventClick={vi.fn()} />)
    // The suspend band should contain a <text> element with "suspended" and a duration like "1m"
    const svgTexts = Array.from(document.querySelectorAll('text'))
    const suspendText = svgTexts.find((el) => /suspended/i.test(el.textContent ?? ''))
    expect(suspendText).not.toBeNull()
    // The text content should also contain a duration indicator
    const allText = Array.from(document.querySelectorAll('text'))
      .map((el) => el.textContent ?? '')
      .join(' ')
    // duration could be "1m", "60s", or similar
    expect(allText).toMatch(/\d+[ms]|\d+m/)
  })

  it('renders suspend band rect when suspend+resume events present', () => {
    const events: ComsEvent[] = [
      makeEvent(0),
      makeEvent(1_000, { event: 'suspend' as ComsEvent['event'], from: 'coordinator' }),
      makeEvent(3_000, { event: 'resume' as ComsEvent['event'], from: 'coordinator' }),
      makeEvent(4_000),
    ]
    render(<ComsTimeline events={events} onEventClick={vi.fn()} />)
    expect(document.querySelectorAll('[data-kind="suspend-band"]').length).toBeGreaterThanOrEqual(1)
  })

  it('highlighted msg_id adds data-highlighted="true" to matching block', () => {
    render(
      <ComsTimeline
        events={BASIC_EVENTS}
        onEventClick={vi.fn()}
        highlightedMsgId="msg-001"
      />
    )
    const block = document.querySelector('[data-kind="block"][data-msg-id="msg-001"]')
    expect(block).toHaveAttribute('data-highlighted', 'true')
  })

  it('non-highlighted blocks do not have data-highlighted="true"', () => {
    const send2  = makeEvent(50, { event: 'send', from: 'coordinator', to: 'worker-b', msg_id: 'msg-002' })
    const recv2  = makeEvent(600, { event: 'receive', from: 'worker-b', msg_id: 'msg-002' })
    const reply2 = makeEvent(900, { event: 'reply', from: 'worker-b', msg_id: 'msg-002' })

    render(
      <ComsTimeline
        events={[...BASIC_EVENTS, send2, recv2, reply2]}
        onEventClick={vi.fn()}
        highlightedMsgId="msg-001"
      />
    )
    const block2 = document.querySelector('[data-kind="block"][data-msg-id="msg-002"]')
    expect(block2).not.toHaveAttribute('data-highlighted', 'true')
  })

  it('empty events array renders SVG without crashing', () => {
    render(<ComsTimeline events={[]} onEventClick={vi.fn()} />)
    expect(document.querySelector('svg')).toBeInTheDocument()
  })

  it('renders retry-link element when both original and retry msg_ids appear in events', () => {
    // Original conversation: coord sends 'orig-msg', worker-a receives and replies
    const origSend  = makeEvent(0,   { event: 'send',    from: 'coordinator', to: 'worker-a', msg_id: 'orig-msg' })
    const origRecv  = makeEvent(100, { event: 'receive', from: 'worker-a',   msg_id: 'orig-msg' })
    const origReply = makeEvent(500, { event: 'reply',   from: 'worker-a',   msg_id: 'orig-msg' })
    // Retry conversation: coord sends 'retry-msg', worker-a receives and replies
    const retrySend  = makeEvent(600,  { event: 'send',    from: 'coordinator', to: 'worker-a', msg_id: 'retry-msg' })
    const retryRecv  = makeEvent(700,  { event: 'receive', from: 'worker-a',   msg_id: 'retry-msg' })
    const retryReply = makeEvent(1000, { event: 'reply',   from: 'worker-a',   msg_id: 'retry-msg' })

    const events = [origSend, origRecv, origReply, retrySend, retryRecv, retryReply]

    const tasks = [
      { id: 'orig',  msg_id: 'orig-msg',  status: 'failed', step: 'plan', assignee: 'worker-a' },
      { id: 'retry', msg_id: 'retry-msg', status: 'done',   step: 'plan', assignee: 'worker-a', retry_of: 'orig' },
    ] as unknown as TaskSubtask[]

    const { container } = render(
      <ComsTimeline events={events} onEventClick={vi.fn()} tasks={tasks} />
    )
    expect(container.querySelector('[data-kind="retry-link"]')).not.toBeNull()
  })

  it('does not render retry-link when retry subtask msg_id is absent from events', () => {
    // Only original conversation in events — no retry activity block
    const origSend  = makeEvent(0,   { event: 'send',    from: 'coordinator', to: 'worker-a', msg_id: 'orig-msg' })
    const origRecv  = makeEvent(100, { event: 'receive', from: 'worker-a',   msg_id: 'orig-msg' })
    const origReply = makeEvent(500, { event: 'reply',   from: 'worker-a',   msg_id: 'orig-msg' })

    const events = [origSend, origRecv, origReply]

    const tasks = [
      { id: 'orig',  msg_id: 'orig-msg', status: 'failed', step: 'plan', assignee: 'worker-a' },
      // retry subtask has no msg_id — its block won't exist in the timeline
      { id: 'retry', status: 'pending', step: 'plan', assignee: 'worker-a', retry_of: 'orig' },
    ] as unknown as TaskSubtask[]

    const { container } = render(
      <ComsTimeline events={events} onEventClick={vi.fn()} tasks={tasks} />
    )
    expect(container.querySelector('[data-kind="retry-link"]')).toBeNull()
  })

  it('colors activity blocks using normal, slow, and p75 step timing thresholds', () => {
    const events = [
      makeEvent(0, { event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'normal' }),
      makeEvent(100, { event: 'receive', from: 'worker-a', msg_id: 'normal' }),
      makeEvent(200, { event: 'reply', from: 'worker-a', msg_id: 'normal' }),
      makeEvent(300, { event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'p75' }),
      makeEvent(400, { event: 'receive', from: 'worker-a', msg_id: 'p75' }),
      makeEvent(600, { event: 'reply', from: 'worker-a', msg_id: 'p75' }),
      makeEvent(700, { event: 'send', from: 'coordinator', to: 'worker-a', msg_id: 'slow' }),
      makeEvent(800, { event: 'receive', from: 'worker-a', msg_id: 'slow' }),
      makeEvent(1_800, { event: 'reply', from: 'worker-a', msg_id: 'slow' }),
    ]
    const tasks = [
      { id: 'normal-task', msg_id: 'normal', status: 'done', step: 'normal-step', assignee: 'worker-a' },
      { id: 'p75-task', msg_id: 'p75', status: 'done', step: 'p75-step', assignee: 'worker-a' },
      { id: 'slow-task', msg_id: 'slow', status: 'done', step: 'slow-step', assignee: 'worker-a' },
    ] as TaskSubtask[]
    const stepStats = {
      'normal-step': { samples: [], medianMs: 500, p75Ms: 500, slowThresholdMs: 5_000 },
      'p75-step': { samples: [], medianMs: 100, p75Ms: 100, slowThresholdMs: 5_000 },
      'slow-step': { samples: [], medianMs: 100, p75Ms: 500, slowThresholdMs: 900 },
    }
    render(<ComsTimeline events={events} tasks={tasks} stepStats={stepStats} onEventClick={vi.fn()} />)
    expect(document.querySelector('[data-msg-id="normal"]')).toHaveAttribute('fill', 'oklch(0.65 0.20 250)')
    expect(document.querySelector('[data-msg-id="p75"]')).toHaveAttribute('fill', 'oklch(0.80 0.17 80)')
    expect(document.querySelector('[data-msg-id="slow"]')).toHaveAttribute('fill', 'oklch(0.65 0.22 27)')
  })

  it('uses the fixed fallback width when ResizeObserver is unavailable', () => {
    const previous = globalThis.ResizeObserver
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
    try {
      render(<ComsTimeline events={[]} onEventClick={vi.fn()} />)
      expect(document.querySelector('svg')).toBeInTheDocument()
    } finally {
      globalThis.ResizeObserver = previous
    }
  })
})
