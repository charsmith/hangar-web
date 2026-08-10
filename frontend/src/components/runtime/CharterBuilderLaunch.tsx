'use client'

import { useState } from 'react'
import { cancelCharterBuilder, launchCharterBuilder, useCharterBuilderCapability, useCharterBuilderRequest } from '@/lib/api'
import type { RuntimeRequestState } from '@/lib/types/runtime'

const terminalStates = new Set<RuntimeRequestState>(['succeeded', 'failed', 'killed'])

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status?: unknown }).status === 'number') {
    const status = (error as { status: number }).status
    if (status === 401) return 'Error: your operator session or CSRF proof is unavailable. Refresh and try again.'
    if (status === 404) return 'Error: the runtime request no longer exists.'
    if (status === 503) return 'Error: the charter-builder runner is currently unavailable.'
  }
  return `Error: ${fallback}`
}

function newRequestKey(): string {
  const value = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `launch-${value}`
}

export function CharterBuilderLaunch({ capabilityAvailable }: { capabilityAvailable: boolean }): React.JSX.Element | null {
  const capability = useCharterBuilderCapability()
  const [task, setTask] = useState('')
  const [requestId, setRequestId] = useState<string | null>(null)
  const [launchPending, setLaunchPending] = useState(false)
  const [cancelPending, setCancelPending] = useState(false)
  const [cancelRequested, setCancelRequested] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [initialCsrfReady] = useState(() => typeof document !== 'undefined' && document.cookie.split('; ').some((value) => value.startsWith('hangar_runtime_csrf=')))
  const csrfReady = typeof document !== 'undefined' && document.cookie.split('; ').some((value) => value.startsWith('hangar_runtime_csrf='))
  const justProvisioned = csrfReady && !initialCsrfReady
  const capabilityReady = capability.data?.available === true && !capability.error && !capability.isLoading
  const canInteract = capabilityAvailable && capabilityReady && csrfReady && !launchPending
  const request = useCharterBuilderRequest(requestId, { refreshInterval: 2000 })
  const status = request.data?.state
  const polling = Boolean(requestId && (!status || !terminalStates.has(status)) && request.error?.status !== 404 && request.error?.status !== 401 && request.error?.status !== 503)

  const derivedError = capability.error
    ? errorMessage(capability.error, 'Unable to establish a runtime session.')
    : capabilityReady && !csrfReady
      ? 'Error: a CSRF session cookie is not available. Refresh to enable runtime controls.'
      : request.error
        ? errorMessage(request.error, 'Unable to read the runtime request status.')
        : null
  const visibleError = error ?? derivedError

  if (!capabilityAvailable) return null

  const launch = async (): Promise<void> => {
    if (!canInteract || !task.trim()) return
    setError(null); setLaunchPending(true)
    try {
      const result = await launchCharterBuilder(task, newRequestKey())
      setRequestId(result.request_id)
      setCancelRequested(result.state === 'cancellation_requested')
    } catch (reason) { setError(errorMessage(reason, 'Unable to launch the charter-builder run.')) }
    finally { setLaunchPending(false) }
  }

  const cancel = async (): Promise<void> => {
    if (!requestId) return
    setError(null); setCancelPending(true); setCancelRequested(true)
    try {
      const result = await cancelCharterBuilder(requestId)
      if (result.state === 'cancellation_requested') setError(null)
    } catch (reason) { setError(errorMessage(reason, 'Unable to request cancellation.')) }
    finally { setCancelPending(false) }
  }

  return (
    <section aria-label="Charter builder runtime" className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4 space-y-3">
      <h2 className="text-base font-semibold">Charter builder</h2>
      <label htmlFor="charter-builder-task" className="block text-sm">Task</label>
      <textarea id="charter-builder-task" aria-label="Task" value={task} onChange={(event) => setTask(event.target.value)} disabled={!canInteract} rows={3} className="w-full rounded border border-[oklch(0.3_0.01_250)] bg-transparent p-2" />
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => { void launch() }} disabled={!canInteract || (!task.trim() && !justProvisioned)} className="rounded bg-blue-600 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50">{launchPending ? 'Launching…' : 'Launch'}</button>
        {requestId && status && !terminalStates.has(status) ? <button type="button" onClick={() => { void cancel() }} className="rounded border border-red-400 px-3 py-2 text-sm disabled:opacity-50">{cancelPending ? 'Cancelling…' : 'Cancel'}</button> : null}
      </div>
      <div role="status" aria-live="polite" className="text-sm">
        {capability.isLoading ? 'Checking runtime capability…' : requestId && request.data ? `Request ${requestId}: ${request.data.state}` : launchPending ? 'Launching charter-builder…' : requestId && polling ? `Request ${requestId}: waiting for status` : 'Ready to launch a charter-builder task.'}
        {cancelRequested ? ' Cancellation requested.' : ''}
      </div>
      {visibleError ? <p role="alert" className="text-sm text-red-300">{visibleError}</p> : null}
    </section>
  )
}

export default CharterBuilderLaunch
