import React from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const pair = {
  sendOrReceiveEvent: { ts: '2026-01-01T00:00:00Z', event: 'send', from: 'coordinator', msg_id: 'missing' },
  replyEvent: { ts: '2026-01-01T00:00:01Z', event: 'reply', from: 'worker', msg_id: 'missing' },
  agentName: 'worker', msgId: 'missing',
}
vi.mock('@/lib/utils/timeScale', () => ({
  buildAgentOrder: () => ['coordinator'],
  buildTimeScale: () => ({ tMinMs: 0, tMaxMs: 1, availableWidthPx: 100, suspendBands: [] }),
  timeToX: () => 10,
  buildActivityPairs: () => [pair],
  buildSuspendBands: () => [],
}))

describe('ComsTimeline defensive branch behavior', () => {
  it('renders safely when an activity worker is absent from the computed lanes', async () => {
    const { ComsTimeline } = await import('@/components/runs/ComsTimeline')
    render(<ComsTimeline events={[{ ts: '2026-01-01T00:00:00Z', event: 'send', from: 'coordinator' }]} onEventClick={vi.fn()} />)
    expect(document.querySelector('svg')).toBeInTheDocument()
    expect(document.querySelector('[data-kind="block"]')).toBeNull()
    expect(document.querySelector('[data-kind="message-line"]')).toBeNull()
  })
})
