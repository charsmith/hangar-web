'use client'
import type { CommitDetailEnvelope, CommitDetail, DiffLine } from '@/lib/types/commits'

export interface CommitDetailViewerProps { detail?: CommitDetailEnvelope; isLoading: boolean; error?: unknown; onBack: () => void }

function lineView(line: DiffLine, index: number): React.ReactElement {
  if (line.kind === 'hunk') return <div key={index} role="separator" aria-label={line.text} className="bg-blue-950/30 px-2 py-1 font-mono text-xs">{line.text}</div>
  const prefix = line.kind === 'addition' ? '+' : line.kind === 'deletion' ? '-' : line.kind === 'context' ? ' ' : ''
  const cls = line.kind === 'addition' ? 'bg-green-950/40' : line.kind === 'deletion' ? 'bg-red-950/40' : ''
  return <div key={index} className={`grid grid-cols-[4rem_4rem_1fr] font-mono text-xs ${cls}`}><span aria-label="old line number" className="px-2 text-right">{line.oldLine ?? ''}</span><span aria-label="new line number" className="px-2 text-right">{line.newLine ?? ''}</span><pre className="overflow-x-auto whitespace-pre px-2"><span>{prefix}</span>{line.text}</pre></div>
}

function detailBody(detail: CommitDetail): React.ReactElement {
  const header = detail.header
  const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`
  const sourceLabel = detail.inspectionSource === 'snapshot' ? 'Saved snapshot' : detail.source === 'live' ? 'Live worktree' : 'Saved metadata'
  return <div className="space-y-4"><div className="flex items-center gap-3"><h1 className="text-xl font-semibold">{header.subject}</h1></div><div className="space-y-1 text-sm"><div>{sourceLabel}</div><div className="font-mono break-all">{header.sha} <span className="text-xs">({header.shortSha})</span></div><div>{header.provenance} · {header.status}{detail.inspectionSource && detail.inspectionSource !== 'snapshot' ? ` · ${detail.inspectionSource}` : ''}</div><pre className="whitespace-pre-wrap break-words">{header.message}</pre><div>Author: {header.authorName ?? '—'} {header.authorEmail ?? ''} {header.authoredAt ?? ''}</div><div>Committer: {header.committerName ?? '—'} {header.committerEmail ?? ''} {header.committedAt ?? ''}</div></div><div className="text-sm">{plural(detail.summary.filesChanged, 'file')} · {plural(detail.summary.additions, 'addition')} · {plural(detail.summary.deletions, 'deletion')}{detail.summary.filesNotListed ? ` · ${detail.summary.filesNotListed} files not listed` : ''}</div><div className="space-y-2">{detail.files.map((fileDetail, fileIndex) => <details key={fileDetail.file.id ?? `${fileDetail.file.path}-${fileIndex}`} className="rounded border border-slate-700"><summary className="cursor-pointer px-3 py-2">{fileDetail.file.path}{fileDetail.file.oldPath ? ` ← ${fileDetail.file.oldPath}` : ''} <span className="ml-2 text-green-300">+{fileDetail.file.additions}</span> <span className="text-red-300">-{fileDetail.file.deletions}</span> {fileDetail.file.binary ? '(binary)' : ''} {fileDetail.file.status === 'renamed' ? '(renamed)' : ''}</summary><div>{fileDetail.file.patchState === 'truncated' ? <p className="p-2 text-amber-300">Patch truncated.</p> : null}{fileDetail.file.patchState === 'omitted' ? <p aria-label="Patch omitted" className="p-2 text-amber-300">Patch not retained.</p> : null}{fileDetail.file.patchState === 'binary' || fileDetail.file.binary ? <p className="p-2">Text diff unavailable for this file.</p> : null}{fileDetail.file.patchState === 'empty' ? <p className="p-2">No content changes.</p> : null}{fileDetail.file.patchState !== 'omitted' && fileDetail.file.patchState !== 'binary' && fileDetail.file.patchState !== 'empty' ? fileDetail.lines.map(lineView) : null}{fileDetail.diffText ? <pre className="p-2">{fileDetail.diffText}</pre> : null}</div></details>)}</div><section><h2 className="text-lg font-medium">Uncommitted changes</h2>{detail.uncommittedChanges.length ? <ul>{detail.uncommittedChanges.map((change) => <li key={`${change.status}-${change.path}`}>{change.status} {change.path}</li>)}</ul> : <p>None</p>}</section>{!detail.files.length ? <p>No files in this empty commit.</p> : null}</div>
}

interface UnavailableBody {
  message?: string
  header?: { sha?: string; shortSha?: string; subject?: string; provenance?: string; status?: string }
  inspectionSource?: string
  worktreePathDiagnostic?: string
  pathDiagnostics?: { path?: { reason?: string }; worktreePath?: { reason?: string }; repoDir?: { reason?: string } }
}
function unavailableBody(value: unknown): UnavailableBody | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  const headerValue = body.header
  const header = typeof headerValue === 'object' && headerValue !== null && !Array.isArray(headerValue) ? headerValue as Record<string, unknown> : undefined
  const diagnosticsValue = body.pathDiagnostics
  const diagnostics = typeof diagnosticsValue === 'object' && diagnosticsValue !== null && !Array.isArray(diagnosticsValue) ? diagnosticsValue as Record<string, unknown> : undefined
  const reason = (key: string): { reason?: string } | undefined => {
    const item = diagnostics?.[key]
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return undefined
    const candidate = (item as Record<string, unknown>).reason
    return typeof candidate === 'string' ? { reason: candidate } : undefined
  }
  return {
    message: typeof body.message === 'string' ? body.message : undefined,
    header: header ? {
      ...(typeof header.sha === 'string' ? { sha: header.sha } : {}),
      ...(typeof header.shortSha === 'string' ? { shortSha: header.shortSha } : {}),
      ...(typeof header.subject === 'string' ? { subject: header.subject } : {}),
      ...(typeof header.provenance === 'string' ? { provenance: header.provenance } : {}),
      ...(typeof header.status === 'string' ? { status: header.status } : {}),
    } : undefined,
    inspectionSource: typeof body.inspectionSource === 'string' ? body.inspectionSource : undefined,
    worktreePathDiagnostic: typeof body.worktreePathDiagnostic === 'string' ? body.worktreePathDiagnostic : undefined,
    pathDiagnostics: { path: reason('path'), worktreePath: reason('worktreePath'), repoDir: reason('repoDir') },
  }
}
function errorBody(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return undefined
  const body = (error as { body?: unknown }).body
  return body
}
function unavailableView(value: unknown, fallback: string, onBack: () => void): React.ReactElement {
  const body = unavailableBody(value)
  const message = body?.message ?? fallback
  const diagnosticReasons = [body?.worktreePathDiagnostic, body?.pathDiagnostics?.path?.reason, body?.pathDiagnostics?.worktreePath?.reason, body?.pathDiagnostics?.repoDir?.reason].filter((reason): reason is string => Boolean(reason))
  return <div className="mt-4 space-y-3" role="region" aria-label="Diff unavailable"><button type="button" onClick={onBack}>Back</button><h1 aria-label="Diff unavailable" className="text-xl font-semibold">Diff</h1><p>{message}</p>{body?.header ? <div className="space-y-1 text-sm"><div className="font-mono break-all">{body.header.sha ?? body.header.shortSha ?? 'Commit SHA unavailable'}</div>{body.header.subject ? <div>{body.header.subject}</div> : null}{body.header.provenance || body.header.status ? <div>{body.header.provenance ?? ''}{body.header.provenance && body.header.status ? ' · ' : ''}{body.header.status ?? ''}</div> : null}</div> : null}{body?.inspectionSource ? <p className="text-sm">Inspection source: {body.inspectionSource}</p> : null}{diagnosticReasons.length ? <p className="text-sm">Path diagnostics: {diagnosticReasons.join(', ')}</p> : null}</div>
}

export function CommitDetailViewer({ detail, isLoading, error, onBack }: CommitDetailViewerProps): React.ReactElement {
  if (isLoading) return <div aria-busy="true" className="animate-pulse h-32 rounded bg-slate-800" />
  if (error) {
    const body = errorBody(error)
    const unavailable = unavailableBody(body)
    if (unavailable) return unavailableView(body, error instanceof Error ? error.message : 'Unable to load commit detail.', onBack)
    return <div role="alert">{error instanceof Error ? error.message : 'Unable to load commit detail.'}</div>
  }
  if (!detail) return <div role="alert">Commit detail unavailable.</div>
  if (detail.state !== 'ok' && detail.state !== 'empty' && 'message' in detail) return unavailableView(detail, detail.message, onBack)
  return <div className="mt-4 space-y-4"><button type="button" onClick={onBack}>Back</button>{detailBody(detail)}</div>
}
