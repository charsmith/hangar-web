import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  capability: vi.fn(),
  request: vi.fn(),
  launch: vi.fn(),
  cancel: vi.fn(),
}))
vi.mock('@/lib/api', () => ({
  useCharterBuilderCapability: state.capability,
  useCharterBuilderRequest: state.request,
  launchCharterBuilder: state.launch,
  cancelCharterBuilder: state.cancel,
}))

const queued = { request_id: 'request_1', charter: 'charter-builder', state: 'queued', runner_ready: true }
const finalStates = ['succeeded', 'failed', 'killed'] as const

async function component() {
  const mod = await import('@/components/runtime/CharterBuilderLaunch')
  return (mod.default ?? mod.CharterBuilderLaunch) as React.ComponentType<{ capabilityAvailable: boolean }>
}
function csrf(value = 'csrf') { Object.defineProperty(document, 'cookie', { configurable: true, value: value ? `hangar_runtime_csrf=${value}` : '' }) }
beforeEach(() => {
  vi.resetModules(); vi.restoreAllMocks(); csrf('csrf')
  state.capability.mockReset().mockReturnValue({ data: { available: true, state: 'available' }, error: undefined, isLoading: false })
  state.request.mockReset().mockReturnValue({ data: undefined, error: undefined, isLoading: false })
  state.launch.mockReset().mockResolvedValue(queued)
  state.cancel.mockReset().mockResolvedValue({ ...queued, state: 'cancellation_requested' })
})

describe('CharterBuilderLaunch accessible runtime controls', () => {
  it('renders nothing when the server gate says capability is unavailable', async () => {
    const Launch = await component()
    const { container } = render(<Launch capabilityAvailable={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders a labeled task input and does not flash controls while capability fetch is pending', async () => {
    state.capability.mockReturnValue({ data: undefined, error: undefined, isLoading: true })
    const Launch = await component()
    render(<Launch capabilityAvailable />)
    expect(screen.getByRole('status')).toHaveTextContent(/checking/i)
    expect(screen.queryByRole('button', { name: /launch/i })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: /task/i })).toBeDisabled()
  })

  it('keeps launch disabled until capability provisioning and the non-HttpOnly CSRF cookie both complete', async () => {
    csrf('')
    state.capability.mockReturnValue({ data: { available: true, state: 'available' }, error: undefined, isLoading: false })
    const Launch = await component(); const { rerender } = render(<Launch capabilityAvailable />)
    expect(screen.getByRole('button', { name: /launch/i })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent(/csrf|session/i)
    csrf('csrf')
    rerender(<Launch capabilityAvailable />)
    expect(screen.getByRole('button', { name: /launch/i })).toBeEnabled()
  })

  it('requires non-empty task text and shows an accessible pending state during launch', async () => {
    const Launch = await component(); render(<Launch capabilityAvailable />)
    const button = screen.getByRole('button', { name: /launch/i })
    expect(button).toBeDisabled()
    const task = screen.getByRole('textbox', { name: /task/i })
    await userEvent.type(task, 'Build the dashboard')
    expect(button).toBeEnabled()
    state.launch.mockImplementation(() => new Promise(() => undefined))
    fireEvent.click(button)
    expect(button).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent(/launch|pending|starting/i)
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('shows launch result publicly without exposing runner internals and starts request polling', async () => {
    const Launch = await component(); render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(state.launch).toHaveBeenCalledWith('Build', expect.any(String)))
    expect(screen.getByText(/request_1/)).toBeInTheDocument()
    expect(state.request).toHaveBeenCalledWith('request_1', expect.anything())
    expect(screen.queryByText(/private|manifest|path|token/i)).not.toBeInTheDocument()
  })

  it.each(finalStates)('stops polling and exposes the %s terminal state', async (terminal) => {
    state.request.mockReturnValue({ data: { ...queued, state: terminal }, error: undefined, isLoading: false })
    const Launch = await component(); render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(screen.getByText(new RegExp(terminal))).toBeInTheDocument())
    expect(state.request).toHaveBeenCalledWith('request_1', expect.objectContaining({ refreshInterval: 2000 }))
  })

  it('continues polling through cancellation_requested until killed', async () => {
    state.request.mockReturnValue({ data: { ...queued, state: 'cancellation_requested' }, error: undefined, isLoading: false })
    const Launch = await component(); render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(screen.getByText(/cancellation_requested/i)).toBeInTheDocument())
    expect(state.request).toHaveBeenCalledWith('request_1', expect.objectContaining({ refreshInterval: 2000 }))
    expect(screen.queryByText(/finished|complete/i)).not.toBeInTheDocument()
  })

  it('cancels exactly once, keeps cancellation visible, and permits retry after failure', async () => {
    state.request.mockReturnValue({ data: { ...queued, state: 'running' }, error: undefined, isLoading: false })
    const Launch = await component(); render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(state.cancel).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent(/cancellation/i)
    state.cancel.mockRejectedValueOnce(new Error('temporary'))
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/cancel/i))
    expect(screen.getByRole('button', { name: /cancel/i })).toBeEnabled()
  })

  it.each([
    ['launch', () => state.launch.mockRejectedValue(new Error('launch failed'))],
    ['status 404', () => state.request.mockReturnValue({ data: undefined, error: { status: 404, message: 'missing' }, isLoading: false })],
    ['session', () => state.request.mockReturnValue({ data: undefined, error: { status: 401, message: 'session expired' }, isLoading: false })],
    ['runner unavailable', () => state.request.mockReturnValue({ data: undefined, error: { status: 503, message: 'unavailable' }, isLoading: false })],
  ] as const)('shows accessible %s error text and keeps internals hidden', async (_name, setup) => {
    setup(); const Launch = await component(); render(<Launch capabilityAvailable />)
    if (_name === 'launch') {
      await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
      fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    }
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent(/error|failed|missing|session|unavailable/i)
    expect(screen.getByRole('alert')).not.toHaveTextContent(/token|manifest|\/private/i)
  })

  it('shows a generic capability error without exposing the response detail', async () => {
    state.capability.mockReturnValue({ data: undefined, error: { status: 500, message: 'private runner detail' }, isLoading: false })
    const Launch = await component(); render(<Launch capabilityAvailable />)
    expect(screen.getByRole('alert')).toHaveTextContent(/runtime session/i)
    expect(screen.getByRole('alert')).not.toHaveTextContent(/private runner detail|token|runner\.internal/i)
  })

  it('shows the generic status fallback for a non-HTTP request error', async () => {
    state.request.mockReturnValue({ data: undefined, error: new Error('private status detail'), isLoading: false })
    const Launch = await component(); render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/unable to read/i))
    expect(screen.getByRole('alert')).not.toHaveTextContent(/private status detail/i)
  })

  it('renders waiting status while a request has started but has no response yet', async () => {
    state.request.mockReturnValue({ data: undefined, error: undefined, isLoading: false })
    const Launch = await component(); const { rerender } = render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(screen.getByText(/request_1: waiting for status/i)).toBeInTheDocument())
    rerender(<Launch capabilityAvailable />)
    expect(screen.getByRole('status')).toHaveTextContent(/waiting/i)
  })

  it('keeps cancellation state visible when the server returns a non-terminal cancellation response', async () => {
    state.request.mockReturnValue({ data: { ...queued, state: 'running' }, error: undefined, isLoading: false })
    state.cancel.mockResolvedValue({ ...queued, state: 'running' })
    const Launch = await component(); render(<Launch capabilityAvailable />)
    await userEvent.type(screen.getByRole('textbox', { name: /task/i }), 'Build')
    fireEvent.click(screen.getByRole('button', { name: /launch/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/cancellation requested/i))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
