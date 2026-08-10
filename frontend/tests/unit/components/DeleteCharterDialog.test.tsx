import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DeleteCharterDialog } from '@/components/charters/DeleteCharterDialog'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const preview = {
  runCount: 2,
  charter: { repo: 'hangar', path: 'charters/demo.yml' },
  exclusiveAgents: [
    { name: 'exclusive', file: { repo: 'pi_agents', path: 'agents/exclusive.md' } },
  ],
  sharedAgents: [
    {
      name: 'shared',
      references: [{ charterName: 'other', charterSource: 'hangar' }],
      usedByOthers: ['other'],
    },
  ],
  deletable: true,
  // Legacy fields keep the old component renderable while assertions require the new DTO/UI.
  uniqueAgents: [{ name: 'exclusive', repoName: 'pi_agents', canDelete: true, usedByOthers: [] }],
  hasCharterFile: true,
  charterRepoName: 'hangar',
  canDeleteCharter: true,
}

beforeEach(() => {
  router.push.mockReset()
  router.refresh.mockReset()
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(preview), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
  )
})

async function openDialog() {
  render(<DeleteCharterDialog charterName="demo" />)
  fireEvent.click(screen.getByRole('button', { name: /delete/i }))
  await screen.findByRole('dialog')
}

describe('DeleteCharterDialog safety and accessibility', () => {
  it('shows mandatory non-toggleable YAML using only safe repository-relative path', async () => {
    await openDialog()
    await screen.findByText('charters/demo.yml')
    expect(screen.getByText('charters/demo.yml')).toBeInTheDocument()
    expect(screen.queryByDisplayValue(/demo\.yml/)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('/Users/')
  })

  it('offers only exclusive agents for selection and labels every form control', async () => {
    await openDialog()
    const exclusive = await screen.findByRole('checkbox', { name: /exclusive/i })
    expect(exclusive).toBeEnabled()
    expect(screen.queryByRole('checkbox', { name: /shared/i })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /commit message/i })).toBeInTheDocument()
  })

  it('uses skeletons for preview loading and has an accessible close control', async () => {
    let resolve!: (value: Response) => void
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done
      })
    )
    await openDialog()
    expect(document.querySelector('[class*="animate-pulse"]')).toBeInTheDocument()
    expect(screen.queryByText(/^Loading/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument()
    await act(async () => {
      resolve(new Response(JSON.stringify(preview), { status: 200 }))
    })
  })

  it('announces progress politely and failures assertively without redirecting or claiming success', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify(preview), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'stale selection' }), { status: 409 })
      )
    await openDialog()
    fireEvent.click(await screen.findByRole('button', { name: /confirm delete/i }))
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    expect(await screen.findByRole('alert')).toHaveTextContent(/stale selection/i)
    expect(router.push).not.toHaveBeenCalled()
    expect(screen.queryByText(/deleted.*redirecting/i)).not.toBeInTheDocument()
  })

  it('submits only selected exclusive agents and bounded message; YAML is implicit', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify(preview), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deletedRuns: true, gitResults: [], errors: [] }), {
          status: 200,
        })
      )
    await openDialog()
    const message = await screen.findByRole('textbox', { name: /commit message/i })
    fireEvent.change(message, { target: { value: 'remove demo charter' } })
    fireEvent.click(screen.getByRole('button', { name: /confirm delete/i }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    const init = vi.mocked(fetch).mock.calls[1][1] as RequestInit
    expect(JSON.parse(String(init.body))).toEqual({
      deleteAgents: ['exclusive'],
      commitMessage: 'remove demo charter',
    })
  })

  it('redirects and refreshes after a successful cleanup response', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(preview), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ deletedRuns: true }), { status: 200 }))
    await openDialog()
    fireEvent.click(await screen.findByRole('button', { name: /confirm delete/i }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/charters'))
    expect(router.refresh).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('uses the legacy charterFile field and hides the empty exclusive-agent section', async () => {
    const legacyPreview = { ...preview, charter: undefined, charterFile: { repo: 'hangar', path: 'charters/legacy.yml' }, exclusiveAgents: [] }
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(legacyPreview), { status: 200 }))
    await openDialog()
    expect(await screen.findByText('charters/legacy.yml')).toBeInTheDocument()
    expect(screen.queryByText(/exclusive agents/i)).not.toBeInTheDocument()
  })

  it('allows deselecting an exclusive agent and disables confirmation for a blank message', async () => {
    await openDialog()
    const checkbox = await screen.findByRole('checkbox', { name: /exclusive/i })
    fireEvent.click(checkbox)
    expect(checkbox).not.toBeChecked()
    const message = screen.getByRole('textbox', { name: /commit message/i })
    fireEvent.change(message, { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: /confirm delete/i })).toBeDisabled()
  })

  it('uses a generic preview error when the fetch rejects with a non-Error value', async () => {
    vi.mocked(fetch).mockRejectedValueOnce('network failed')
    await openDialog()
    expect(await screen.findByRole('alert')).toHaveTextContent(/failed to load deletion preview/i)
  })
})
