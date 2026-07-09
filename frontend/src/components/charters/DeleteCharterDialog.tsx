'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import * as Dialog from '@radix-ui/react-dialog'
import { Trash2, X, AlertTriangle, Loader2, CheckCircle, XCircle, GitCommit } from 'lucide-react'

interface AgentInfo {
  name: string
  repoName: string | null
  canDelete: boolean
  usedByOthers: string[]
}

interface DeletableInfo {
  runCount: number
  uniqueAgents: AgentInfo[]
  sharedAgents: AgentInfo[]
  hasCharterFile: boolean
  charterRepoName: string | null
  canDeleteCharter: boolean
}

interface DeleteCharterDialogProps {
  charterName: string
}

export function DeleteCharterDialog({ charterName }: DeleteCharterDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<DeletableInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [done, setDone] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  // Selection state
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set())
  const [deleteCharterYaml, setDeleteCharterYaml] = useState(false)
  const [commitMessage, setCommitMessage] = useState('')

  // Fetch deletable info when dialog opens
  useEffect(() => {
    if (!open) return
    setLoading(true)
    setDone(false)
    setErrors([])
    setSelectedAgents(new Set())
    setDeleteCharterYaml(false)
    fetch(`/api/v0/charters/${charterName}/deletable`)
      .then((r) => r.json())
      .then((data: DeletableInfo) => {
        setInfo(data)
        // Pre-select all unique agents that can be deleted
        setSelectedAgents(new Set(data.uniqueAgents.filter((a) => a.canDelete).map((a) => a.name)))
        // Default charter yaml to checked if deletable
        setDeleteCharterYaml(data.canDeleteCharter)
        // Auto-generate commit message
        const parts = [`delete ${charterName} runs`]
        if (data.uniqueAgents.length > 0) {
          parts.push(`remove ${data.uniqueAgents.map((a) => a.name).join(', ')} agent${data.uniqueAgents.length > 1 ? 's' : ''}`)
        }
        setCommitMessage(`chore: ${parts.join(', ')}`)
      })
      .catch(() => setErrors(['Failed to load charter info']))
      .finally(() => setLoading(false))
  }, [open, charterName])

  // Update commit message when selections change
  useEffect(() => {
    if (!info) return
    const parts = [`delete ${charterName} runs`]
    if (selectedAgents.size > 0) {
      parts.push(`remove ${[...selectedAgents].join(', ')} agent${selectedAgents.size > 1 ? 's' : ''}`)
    }
    if (deleteCharterYaml) parts.push(`remove ${charterName}.yaml`)
    setCommitMessage(`chore: ${parts.join(', ')}`)
  }, [selectedAgents, deleteCharterYaml, charterName, info])

  const toggleAgent = (name: string) => {
    setSelectedAgents((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const handleDelete = async () => {
    setDeleting(true)
    setErrors([])
    try {
      const res = await fetch(`/api/v0/charters/${charterName}/runs`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deleteAgents: [...selectedAgents],
          deleteCharterYaml,
          commitMessage,
        }),
      })
      const result = await res.json() as { deletedRuns: boolean; errors: string[]; gitResults: { repo: string; success: boolean; sha?: string; error?: string }[] }
      if (result.errors?.length) setErrors(result.errors)
      if (result.deletedRuns) {
        setDone(true)
        // Only auto-redirect when everything succeeded. If git operations
        // failed the user needs to see the errors before we navigate away.
        if (!result.errors?.length) {
          setTimeout(() => {
            setOpen(false)
            router.push('/charters')
            router.refresh()
          }, 1800)
        }
      }
    } catch (err) {
      setErrors([String(err)])
    } finally {
      setDeleting(false)
    }
  }

  const hasGitItems = selectedAgents.size > 0 || deleteCharterYaml

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button className="flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-md)] text-sm border border-[oklch(0.65_0.22_27/0.4)] text-[oklch(0.65_0.22_27)] hover:bg-[oklch(0.65_0.22_27/0.10)] transition-colors">
          <Trash2 className="w-3.5 h-3.5" />
          Delete
        </button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60 z-40 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-full max-w-lg bg-[oklch(0.13_0.015_250)] border border-[oklch(0.25_0.010_250)] rounded-[var(--radius-lg)] shadow-2xl p-6 space-y-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-[oklch(0.65_0.22_27)] shrink-0" />
              <Dialog.Title className="text-base font-semibold text-[oklch(0.95_0.005_250)]">
                Delete <span className="font-mono">{charterName}</span>
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button className="text-[oklch(0.40_0.010_250)] hover:text-[oklch(0.95_0.005_250)] transition-colors">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          {loading && (
            <div className="flex items-center gap-2 text-sm text-[oklch(0.58_0.010_250)]">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </div>
          )}

          {!loading && info && !done && (
            <>
              {/* Runs — always deleted */}
              <div className="rounded-[var(--radius-md)] bg-[oklch(0.65_0.22_27/0.08)] border border-[oklch(0.65_0.22_27/0.25)] p-3">
                <div className="flex items-center gap-2">
                  <input type="checkbox" checked readOnly className="accent-[oklch(0.65_0.22_27)]" />
                  <span className="text-sm text-[oklch(0.95_0.005_250)] font-medium">
                    {info.runCount} run{info.runCount !== 1 ? 's' : ''} permanently deleted
                  </span>
                </div>
                <p className="text-xs text-[oklch(0.50_0.010_250)] mt-1 ml-5">
                  Run artifacts are not git-tracked — this cannot be undone.
                </p>
              </div>

              {/* Unique agents */}
              {info.uniqueAgents.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                    Agents only used by this charter
                  </p>
                  {info.uniqueAgents.map((a) => (
                    <label key={a.name} className={`flex items-center gap-2.5 ${a.canDelete ? 'cursor-pointer group' : 'opacity-50 cursor-not-allowed'}`}>
                      <input
                        type="checkbox"
                        checked={selectedAgents.has(a.name)}
                        onChange={() => a.canDelete && toggleAgent(a.name)}
                        disabled={!a.canDelete}
                        className="accent-[oklch(0.65_0.20_250)]"
                      />
                      <span className="font-mono text-sm text-[oklch(0.85_0.005_250)] group-hover:text-white transition-colors">
                        {a.name}.md
                      </span>
                      {a.repoName && (
                        <span className="text-xs text-[oklch(0.40_0.010_250)]">
                          in <span className="font-mono">{a.repoName}</span>
                        </span>
                      )}
                      {!a.canDelete && (
                        <span className="text-xs text-[oklch(0.40_0.010_250)] italic">git unavailable</span>
                      )}
                    </label>
                  ))}
                </div>
              )}

              {/* Shared agents (informational) */}
              {info.sharedAgents.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider">
                    Shared agents (not offered for deletion)
                  </p>
                  {info.sharedAgents.map((a) => (
                    <div key={a.name} className="flex items-center gap-2 text-xs text-[oklch(0.40_0.010_250)]">
                      <span className="font-mono">{a.name}</span>
                      <span>— also used by {a.usedByOthers.join(', ')}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Charter YAML */}
              {info.hasCharterFile && (
                <label className={`flex items-center gap-2.5 ${info.canDeleteCharter ? 'cursor-pointer group' : 'opacity-50 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    checked={deleteCharterYaml}
                    onChange={(e) => info.canDeleteCharter && setDeleteCharterYaml(e.target.checked)}
                    disabled={!info.canDeleteCharter}
                    className="accent-[oklch(0.65_0.20_250)]"
                  />
                  <span className="font-mono text-sm text-[oklch(0.85_0.005_250)] group-hover:text-white transition-colors">
                    {charterName}.yaml
                  </span>
                  {info.charterRepoName && (
                    <span className="text-xs text-[oklch(0.40_0.010_250)]">
                      in <span className="font-mono">{info.charterRepoName}</span>
                    </span>
                  )}
                  {!info.canDeleteCharter && (
                    <span className="text-xs text-[oklch(0.40_0.010_250)] italic">git unavailable</span>
                  )}
                </label>
              )}

              {/* Git commit message */}
              {hasGitItems && (
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[oklch(0.58_0.010_250)]">
                    <GitCommit className="w-3.5 h-3.5" />
                    Commit message
                  </label>
                  <input
                    type="text"
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] bg-[oklch(0.18_0.010_250)] border border-[oklch(0.25_0.010_250)] text-sm text-[oklch(0.95_0.005_250)] font-mono focus:outline-none focus:ring-1 focus:ring-[oklch(0.65_0.20_250)]"
                  />
                </div>
              )}

              {errors.length > 0 && (
                <div className="text-xs text-[oklch(0.65_0.22_27)] space-y-0.5">
                  {errors.map((e, i) => <div key={i}>{e}</div>)}
                </div>
              )}

              <div className="flex gap-3 pt-1">
                <Dialog.Close asChild>
                  <button className="flex-1 px-4 py-2 rounded-[var(--radius-md)] text-sm border border-[oklch(0.25_0.010_250)] text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.95_0.005_250)] transition-colors">
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-[var(--radius-md)] text-sm bg-[oklch(0.65_0.22_27)] text-white hover:bg-[oklch(0.60_0.22_27)] disabled:opacity-60 transition-colors"
                >
                  {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  {deleting ? 'Deleting…' : 'Confirm delete'}
                </button>
              </div>
            </>
          )}

          {done && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[oklch(0.72_0.17_150)]">
                <CheckCircle className="w-5 h-5" />
                <span className="text-sm font-medium">
                  {errors.length > 0 ? 'Runs deleted — git errors below.' : 'Deleted. Redirecting…'}
                </span>
              </div>
              {errors.length > 0 && (
                <div className="space-y-1">
                  {errors.map((e, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-xs text-[oklch(0.80_0.17_80)]">
                      <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span className="font-mono">{e}</span>
                    </div>
                  ))}
                  <button
                    onClick={() => { setOpen(false); router.push('/charters'); router.refresh() }}
                    className="mt-2 text-xs text-[oklch(0.65_0.20_250)] hover:underline"
                  >
                    Go to charters →
                  </button>
                </div>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
