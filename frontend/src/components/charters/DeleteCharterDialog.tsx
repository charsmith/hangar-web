'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import * as Dialog from '@radix-ui/react-dialog'
import { Trash2, X } from 'lucide-react'
import type { PublicAgentCandidate, PublicRepoPath, PublicSharedAgent } from '@/lib/types/charter'
interface Preview {
  runCount: number
  charter?: PublicRepoPath
  charterFile?: PublicRepoPath
  exclusiveAgents: PublicAgentCandidate[]
  sharedAgents: PublicSharedAgent[]
  deletable: boolean
}
export function DeleteCharterDialog({ charterName }: { charterName: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [message, setMessage] = useState(`chore: delete ${charterName}`)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  async function load(): Promise<void> {
    setLoading(true)
    setError(undefined)
    try {
      const response = await fetch(`/api/v0/charters/${encodeURIComponent(charterName)}/deletable`)
      const body = (await response.json()) as Preview & { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Failed to load deletion preview')
      setPreview(body)
      setSelected(body.exclusiveAgents.map((item) => item.name))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Failed to load deletion preview')
    } finally {
      setLoading(false)
    }
  }
  function changeOpen(value: boolean): void {
    setOpen(value)
    if (value) void load()
  }
  async function remove(): Promise<void> {
    setSubmitting(true)
    setError(undefined)
    try {
      const response = await fetch(`/api/v0/charters/${encodeURIComponent(charterName)}/runs`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deleteAgents: selected, commitMessage: message.slice(0, 500) }),
      })
      const body = (await response.json()) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Cleanup failed')
      setOpen(false)
      router.push('/charters')
      router.refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Cleanup failed')
    } finally {
      setSubmitting(false)
    }
  }
  const charter = preview?.charter ?? preview?.charterFile
  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded border border-red-400/40 px-3 py-1.5 text-sm text-red-300"
        >
          <Trash2 className="h-4 w-4" />
          Delete
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 space-y-5 rounded-lg border border-white/10 bg-zinc-950 p-6 shadow-2xl">
          <div className="flex items-start justify-between">
            <div>
              <Dialog.Title className="font-semibold">Delete {charterName}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-zinc-400">
                The charter definition is always deleted. Run artifacts are removed only after Git
                commits succeed.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close deletion dialog"
                className="rounded p-1 text-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          {loading ? (
            <div aria-label="Loading deletion preview" className="space-y-3">
              <div className="h-12 animate-pulse rounded bg-white/10" />
              <div className="h-20 animate-pulse rounded bg-white/10" />
            </div>
          ) : preview ? (
            <>
              <section>
                <h3 className="text-xs font-semibold uppercase text-zinc-400">
                  Required charter YAML
                </h3>
                {charter ? (
                  <p className="mt-2 rounded bg-white/5 p-3 font-mono text-sm">
                    <span className="mr-2 text-zinc-500">{charter.repo}</span>
                    {charter.path}
                  </p>
                ) : null}
              </section>
              {preview.exclusiveAgents.length ? (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold uppercase text-zinc-400">
                    Exclusive agents
                  </legend>
                  {preview.exclusiveAgents.map((agent) => (
                    <label key={agent.name} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Delete exclusive agent ${agent.name}`}
                        checked={selected.includes(agent.name)}
                        onChange={(event) =>
                          setSelected((current) =>
                            event.target.checked
                              ? [...current, agent.name]
                              : current.filter((name) => name !== agent.name)
                          )
                        }
                      />
                      <span>{agent.name}</span>
                      <code className="text-xs text-zinc-500">{agent.file.path}</code>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <div>
                <label
                  htmlFor="cleanup-commit-message"
                  className="mb-1 block text-xs font-semibold uppercase text-zinc-400"
                >
                  Commit message
                </label>
                <input
                  id="cleanup-commit-message"
                  maxLength={500}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  className="w-full rounded border border-white/10 bg-white/5 px-3 py-2"
                />
              </div>
            </>
          ) : null}
          {submitting ? (
            <p role="status" aria-live="polite" className="text-sm text-zinc-300">
              Deleting charter safely…
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <Dialog.Close asChild>
              <button type="button" className="rounded border border-white/10 px-4 py-2">
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={!preview || loading || submitting || !message.trim()}
              onClick={() => void remove()}
              className="rounded bg-red-600 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              Confirm delete
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
