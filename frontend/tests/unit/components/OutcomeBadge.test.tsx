import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

describe('separate lifecycle and result badges', () => {
  it('renders every lifecycle and result label exhaustively', async () => {
    const badges = (await import('@/components/ui/OutcomeBadge')) as Record<
      string,
      React.ComponentType<Record<string, unknown>>
    >
    expect(badges.LifecycleBadge).toEqual(expect.any(Function))
    expect(badges.ResultBadge).toEqual(expect.any(Function))
    const LifecycleBadge = badges.LifecycleBadge
    const ResultBadge = badges.ResultBadge
    for (const status of [
      'starting',
      'running',
      'suspended',
      'completed',
      'failed',
      'killed',
      'partial',
      'rejected',
    ]) {
      const view = render(<LifecycleBadge status={status} />)
      expect(screen.getByText(status)).toBeInTheDocument()
      view.unmount()
    }
    for (const result of ['success', 'rejected', 'failure', 'partial', 'unknown']) {
      const view = render(<ResultBadge result={result} />)
      expect(screen.getByText(result)).toBeInTheDocument()
      view.unmount()
    }
  })

  it('pulses only starting and running lifecycle badges', async () => {
    const { LifecycleBadge } = (await import('@/components/ui/OutcomeBadge')) as unknown as {
      LifecycleBadge: React.ComponentType<{ status: string }>
    }
    for (const status of ['starting', 'running']) {
      const view = render(<LifecycleBadge status={status} />)
      expect(screen.getByText(status)).toHaveClass('animate-pulse')
      view.unmount()
    }
    for (const status of ['suspended', 'completed', 'failed', 'killed']) {
      const view = render(<LifecycleBadge status={status} />)
      expect(screen.getByText(status)).not.toHaveClass('animate-pulse')
      view.unmount()
    }
  })

  it('keeps the legacy outcome badge compatible while normalizing lifecycle labels', async () => {
    const { OutcomeBadge } = await import('@/components/ui/OutcomeBadge')
    const view = render(<OutcomeBadge outcome="success" />)
    expect(screen.getByText('completed')).toBeInTheDocument()
    view.rerender(<OutcomeBadge outcome="error" />)
    expect(screen.getByText('failed')).toBeInTheDocument()
    view.rerender(<OutcomeBadge outcome="delivery_failed" />)
    expect(screen.getByText('failed')).toBeInTheDocument()
  })

  it('renders completed plus rejected as two truthful badges rather than success', async () => {
    const { LifecycleBadge, ResultBadge } =
      (await import('@/components/ui/OutcomeBadge')) as unknown as {
        LifecycleBadge: React.ComponentType<{ status: string }>
        ResultBadge: React.ComponentType<{ result: string }>
      }
    render(
      <>
        <LifecycleBadge status="completed" />
        <ResultBadge result="rejected" />
      </>
    )
    expect(screen.getByText('completed')).toBeInTheDocument()
    expect(screen.getByText('rejected')).toBeInTheDocument()
    expect(screen.queryByText('success')).not.toBeInTheDocument()
  })
})

describe('OutcomeBadge merge_failed outcome', () => {
  it('renders the label "merge failed" when outcome is merge_failed', async () => {
    const { OutcomeBadge } = await import('@/components/ui/OutcomeBadge')
    render(<OutcomeBadge outcome="merge_failed" />)
    expect(screen.getByText('merge failed')).toBeInTheDocument()
  })

  it('applies amber styling when outcome is merge_failed', async () => {
    const { OutcomeBadge } = await import('@/components/ui/OutcomeBadge')
    render(<OutcomeBadge outcome="merge_failed" />)
    const el = screen.getByText('merge failed')
    expect(el).toHaveClass('text-amber-300')
    expect(el).toHaveClass('bg-amber-400/15')
  })

  it('delivery_failed still renders "failed" as a regression guard', async () => {
    const { OutcomeBadge } = await import('@/components/ui/OutcomeBadge')
    render(<OutcomeBadge outcome="delivery_failed" />)
    expect(screen.getByText('failed')).toBeInTheDocument()
  })
})
