import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

const steps = [
  { step: 1, agent: null, model: null, cost: null, status: 'pending', output: null },
  {
    step: 2,
    agent: 'writer',
    model: 'model',
    cost: 1.25,
    status: 'running',
    output: 'draft output',
  },
  { step: 3, agent: 'reviewer', model: null, cost: null, status: 'done', output: 'review output' },
]

async function component() {
  const moduleName = '@/components/runs/' + 'ChainSteps'
  return (
    (await import(/* @vite-ignore */ moduleName)) as {
      ChainSteps: React.ComponentType<{ steps: readonly (typeof steps)[number][] }>
    }
  ).ChainSteps
}

describe('ChainSteps', () => {
  it('renders null-agent/model/cost steps safely as inline pending work', async () => {
    const ChainSteps = await component()
    render(<ChainSteps steps={steps} />)
    expect(screen.getByText('Inline step 1')).toBeInTheDocument()
    expect(screen.getByText('pending')).toBeInTheDocument()
    expect(screen.getByText('writer')).toBeInTheDocument()
  })

  it('renders pending, running, and done state without claiming team members', async () => {
    const ChainSteps = await component()
    render(<ChainSteps steps={steps} />)
    for (const status of ['pending', 'running', 'done'])
      expect(screen.getByText(status)).toBeInTheDocument()
    expect(screen.queryByText(/members/i)).not.toBeInTheDocument()
  })

  it('provides accessible collapsible output with stable controls', async () => {
    const ChainSteps = await component()
    render(<ChainSteps steps={steps} />)
    const trigger = screen.getByRole('button', { name: /output.*step 2/i })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveAttribute('aria-controls')
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('draft output')).toBeVisible()
    fireEvent.keyDown(trigger, { key: ' ' })
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
})
