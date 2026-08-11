'use client'

import { useEffect, useState } from 'react'
import { cancelCharterBuilder, launchCharterBuilder, useCharterBuilderCapability, useCharterBuilderRequest } from '@/lib/api'
import type { RuntimeCapabilityState, RuntimeRequestState } from '@/lib/types/runtime'

const terminalStates = new Set<RuntimeRequestState>(['succeeded', 'failed', 'killed'])
const activeStates = new Set<RuntimeRequestState>(['queued', 'running'])

function terminalMessage(state: RuntimeRequestState): string {
  if (state === 'succeeded') return 'Team process completed; requested charter artifact result is unavailable.'
  if (state === 'failed') return 'Team process failed; requested charter artifact result is unavailable.'
  if (state === 'killed') return 'Team process was killed; requested charter artifact result is unavailable.'
  return `Request status: ${state}`
}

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

export function capabilityMessage(state: RuntimeCapabilityState): string {
  if (state === 'disabled') return 'The charter-builder runtime is disabled.'
  if (state === 'unconfigured') return 'The charter-builder runtime is not configured for this session.'
  if (state === 'unavailable') return 'The charter-builder runner is currently unavailable.'
  return 'The charter-builder runtime is unavailable.'
}

export interface CharterBuilderLaunchProps {
  capabilityAvailable: boolean
}

export function CharterBuilderLaunch({ capabilityAvailable }: CharterBuilderLaunchProps): React.JSX.Element | null {
  const capability = useCharterBuilderCapability()
  const [task, setTask] = useState('')
  const [requestId, setRequestId] = useState<string | null>(null)
  const [launchPending, setLaunchPending] = useState(false)
  const [cancelPending, setCancelPending] = useState(false)
  const [cancelAcknowledged, setCancelAcknowledged] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const csrfReady = typeof document !== 'undefined' && document.cookie.split('; ').some((value) => value.startsWith('hangar_runtime_csrf='))
  const [previousCsrfReady, setPreviousCsrfReady] = useState(csrfReady)
  const justProvisioned = !previousCsrfReady && csrfReady
  useEffect(() => {
    queueMicrotask(() => setPreviousCsrfReady(csrfReady))
  }, [csrfReady])
  const capabilityLoading = capability.isLoading || (!capability.data && !capability.error)
  const capabilityReady = capability.data?.available === true && !capability.error && !capabilityLoading
  // The first disabled call observes the latest SWR snapshot; the second
  // call applies the interval for that snapshot without polling terminal or
  // failed requests. Both calls use the same key and SWR deduplicates them.
  const requestSnapshot = useCharterBuilderRequest(requestId, { refreshInterval: 0 })
  const snapshotState = requestSnapshot.data?.state
  const requestInterval = requestId && !requestSnapshot.error && (!snapshotState || !terminalStates.has(snapshotState)) ? 2000 : 0
  const request = useCharterBuilderRequest(requestId, { refreshInterval: requestInterval })
  const status = request.data?.state
  const polling = Boolean(requestId && !request.error && (!status || !terminalStates.has(status)))
  const canInteract = capabilityAvailable && capabilityReady && csrfReady && !launchPending && !requestId
  const derivedError = capability.error
    ? 'Error: Unable to establish a runtime session.'
    : capability.data && !capability.data.available
      ? capabilityMessage(capability.data.state)
      : capabilityReady && !csrfReady
        ? 'Error: a CSRF session cookie is not available. Refresh to enable runtime controls.'
        : request.error
          ? errorMessage(request.error, 'Unable to read the runtime request status.')
          : null
  const visibleError = error ?? derivedError

  if (!capabilityAvailable) return null
  if (capabilityLoading) {
    return <section data-testid="charter-builder-capability-loading" aria-busy="true" className="space-y-2" role="status" aria-label="Checking runtime capability"><div data-testid="charter-builder-capability-skeleton" className="h-16 animate-pulse rounded bg-[oklch(0.22_0.01_250)]" /><span>Checking runtime capability…</span></section>
  }
  if (capability.error || !capability.data?.available) {
    return <section className="space-y-2" role="status" aria-label="Runtime unavailable"><p role="alert">{capability.error ? 'Error: Unable to establish a runtime session.' : capabilityMessage(capability.data?.state ?? 'unavailable')}</p></section>
  }

  const launch = async (): Promise<void> => {
    if (!canInteract || !task.trim()) return
    setError(null)
    setLaunchPending(true)
    try {
      const result = await launchCharterBuilder(task, newRequestKey())
      setRequestId(result.request_id)
      setCancelAcknowledged(result.state === 'cancellation_requested')
    } catch (reason) {
      setError(errorMessage(reason, 'Unable to launch the charter-builder run.'))
    } finally { setLaunchPending(false) }
  }

  const cancel = async (): Promise<void> => {
    if (!requestId || cancelPending || cancelAcknowledged || !activeStates.has(status ?? 'queued')) return
    setError(null)
    setCancelPending(true)
    try {
      const result = await cancelCharterBuilder(requestId)
      if (result.state === 'cancellation_requested') setCancelAcknowledged(true)
      else setCancelAcknowledged(true)
    } catch (reason) {
      setError(errorMessage(reason, 'Unable to request cancellation.'))
    } finally { setCancelPending(false) }
  }

  const showCancel = Boolean(requestId && activeStates.has(status ?? 'queued') && !cancelAcknowledged && !cancelPending && !request.error)
  return (
    <section aria-label="Charter builder runtime" className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4 space-y-3">
      <h2 className="text-base font-semibold">Charter builder</h2>
      <label htmlFor="charter-builder-task" className="block text-sm">Task</label>
      <textarea id="charter-builder-task" aria-label="Task" value={task} onChange={(event) => setTask(event.target.value)} disabled={!canInteract} rows={3} className="w-full rounded border border-[oklch(0.3_0.01_250)] bg-transparent p-2" />
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => { void launch() }} disabled={!canInteract || (!task.trim() && !justProvisioned)} className="rounded bg-blue-600 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50">Launch</button>
        {showCancel ? <button type="button" onClick={() => { void cancel() }} disabled={cancelPending} className="rounded border border-red-400 px-3 py-2 text-sm disabled:opacity-50">Cancel</button> : null}
      </div>
      {launchPending ? <div data-testid="charter-builder-launch-pending" aria-busy="true" role="status" className="space-y-2"><div data-testid="charter-builder-launch-skeleton" className="h-8 animate-pulse rounded bg-[oklch(0.22_0.01_250)]" /><span>Launching charter-builder…</span></div> : null}
      {polling ? <div data-testid="charter-builder-status-polling" aria-busy="true" role="status" className="space-y-2"><div data-testid="charter-builder-status-skeleton" className="h-8 animate-pulse rounded bg-[oklch(0.22_0.01_250)]" /><span>{requestId}: {status ? `status ${status}` : 'waiting for status'}{cancelAcknowledged ? ' Cancellation requested.' : ''}</span></div> : null}
      {!launchPending && !polling ? <div role="status" aria-live="polite">{requestId && status ? terminalStates.has(status) ? `Request ${requestId}: ${status}. ${terminalMessage(status)}` : `Request ${requestId}: ${status}` : requestId ? `Request ${requestId}: waiting for status` : 'Ready to launch a charter-builder task.'}{cancelAcknowledged ? ' Cancellation requested.' : ''}</div> : null}
      {visibleError ? <p role="alert" className="text-sm text-red-300">{visibleError}</p> : null}
    </section>
  )
}

export default CharterBuilderLaunch
