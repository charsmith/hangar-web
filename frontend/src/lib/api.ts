'use client'
import useSWR, { type SWRConfiguration } from 'swr'
import type { DashboardStats, DashboardWindow, DisplayStatus, ModelStats, PaginatedResponse, ProjectSummary, RunDetail, RunSummary, SessionData } from './types/run'
import type { TaskLedger, CharterStats } from './types/task'
import type { AgentDefinition, CharterDetail, CharterSummary } from './types/charter'
import type { AgentSession } from './types/session'
import type { RunCommits, CommitDetailEnvelope } from './types/commits'
import { RUNTIME_BOOTSTRAP_HEADER, RUNTIME_BOOTSTRAP_VALUE, type CharterBuilderRequest, type RuntimeCapability } from './types/runtime'
import { isValidTimestamp } from './utils/runTiming'
import { isDashboardWindow } from './utils/dashboardWindow'

const BASE = '/api/v0'
export const ACTIVE_POLL_INTERVAL_MS = 5_000

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown
  constructor(status: number, message: string, body: unknown = undefined) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

function conciseErrorMessage(status: number, statusText: string, body: unknown): string {
  if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 500)
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const record = body as Record<string, unknown>
    if (typeof record.message === 'string' && record.message.trim()) return record.message.trim().slice(0, 500)
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim().slice(0, 500)
  }
  return statusText || `Request failed (${status})`
}

async function fetcher<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    let body: unknown
    try {
      const text = await response.text()
      if (text) {
        try { body = JSON.parse(text) as unknown } catch {
          // A malformed JSON response is not a safe diagnostic payload. Plain text
          // responses remain available as the typed body below.
          if (!response.headers.get('content-type')?.toLowerCase().includes('json')) body = text
        }
      }
    } catch { /* Preserve a useful status fallback when reading the body fails. */ }
    throw new ApiError(response.status, conciseErrorMessage(response.status, response.statusText, body), body)
  }
  return response.json() as Promise<T>
}

export function refreshWhileActive(latest?: Pick<RunDetail, 'status' | 'completed'>): number {
  if (!latest || (latest.status === 'starting' || latest.status === 'running') && !isValidTimestamp(latest.completed)) return ACTIVE_POLL_INTERVAL_MS
  return 0
}

function activeConfig<T>(active: boolean, config?: SWRConfiguration<T>): SWRConfiguration<T> {
  return {
    ...config,
    refreshInterval: active ? ACTIVE_POLL_INTERVAL_MS : 0,
    revalidateOnFocus: active,
    revalidateOnReconnect: active,
    shouldRetryOnError: active,
    errorRetryInterval: active ? ACTIVE_POLL_INTERVAL_MS : 0,
  }
}

function collectionConfig<T>(config?: SWRConfiguration<T>): SWRConfiguration<T> {
  return {
    ...config,
    refreshInterval: 0,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
    errorRetryInterval: 0,
    dedupingInterval: config?.dedupingInterval ?? 1_000,
  }
}

function queryKey(pathname: string, query: Record<string, string | number | null | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') continue
    params.set(key, value === null ? '__none__' : String(value))
  }
  const value = params.toString()
  return `${BASE}${pathname}${value ? `?${value}` : ''}`
}

export function useStats(window?: DashboardWindow, config?: SWRConfiguration<DashboardStats>): ReturnType<typeof useSWR<DashboardStats>>
export function useStats(config?: SWRConfiguration<DashboardStats>): ReturnType<typeof useSWR<DashboardStats>>
export function useStats(windowOrConfig?: DashboardWindow | SWRConfiguration<DashboardStats>, config?: SWRConfiguration<DashboardStats>) {
  const selectedWindow = isDashboardWindow(windowOrConfig) ? windowOrConfig : undefined
  const swrConfig = selectedWindow === undefined ? windowOrConfig as SWRConfiguration<DashboardStats> | undefined : config
  const key = selectedWindow === undefined || selectedWindow === 14 ? `${BASE}/stats` : queryKey('/stats', { window: selectedWindow })
  return useSWR<DashboardStats>(key, fetcher, collectionConfig(swrConfig))
}
export interface RunsQuery { charter?: string; project?: string | null; search?: string; status?: DisplayStatus; page?: number; page_size?: number }
export function useRuns(query: RunsQuery = {}, config?: SWRConfiguration<PaginatedResponse<RunSummary>>) {
  return useSWR<PaginatedResponse<RunSummary>>(queryKey('/runs', { ...query }), fetcher, collectionConfig(config))
}

export function useRunDetail(charter: string, runId: string, config?: SWRConfiguration<RunDetail>) {
  const key = charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}` : null
  return useSWR<RunDetail>(key, fetcher, {
    ...config,
    refreshInterval: refreshWhileActive,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: (error: Error) => error instanceof ApiError && error.status === 404,
  })
}

export function useCommitDetail(charter: string, runId: string, hash: string | null, worktree: number | null, active?: boolean, config?: SWRConfiguration<CommitDetailEnvelope>) {
  const runState = useRunDetail(charter, runId)
  const shouldRefresh = active ?? refreshWhileActive(runState.data) > 0
  const valid = hash !== null && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(hash) && Number.isInteger(worktree) && worktree !== null && worktree >= 0
  const key = valid ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/commits/${encodeURIComponent(hash)}?worktree=${worktree}` : null
  return useSWR<CommitDetailEnvelope>(key, fetcher, activeConfig(shouldRefresh, config))
}

export interface RunCommitsQuery { page?: number; page_size?: number }
type RunCommitsConfig = SWRConfiguration<RunCommits>
function splitCommitsOptions(value?: RunCommitsQuery | RunCommitsConfig, config?: RunCommitsConfig): { pagination: RunCommitsQuery; swr: RunCommitsConfig | undefined } {
  if (!value) return { pagination: {}, swr: config }
  const candidate = value as RunCommitsQuery & RunCommitsConfig
  const pagination: RunCommitsQuery = { ...(candidate.page !== undefined ? { page: candidate.page } : {}), ...(candidate.page_size !== undefined ? { page_size: candidate.page_size } : {}) }
  if (config) return { pagination, swr: config }
  const rest = { ...candidate } as RunCommitsConfig & RunCommitsQuery
  delete rest.page
  delete rest.page_size
  return { pagination, swr: rest as RunCommitsConfig }
}
export function useRunCommits(charter: string, runId: string, active = false, paginationOrConfig?: RunCommitsQuery | RunCommitsConfig, config?: RunCommitsConfig) {
  const options = splitCommitsOptions(paginationOrConfig, config)
  const params = new URLSearchParams()
  if (options.pagination.page !== undefined) params.set('page', String(options.pagination.page))
  if (options.pagination.page_size !== undefined) params.set('page_size', String(options.pagination.page_size))
  const query = params.toString()
  const key = charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/commits${query ? `?${query}` : ''}` : null
  return useSWR<RunCommits>(key, fetcher, activeConfig(active, options.swr))
}

export function useRunInput(charter: string, runId: string, active = false, config?: SWRConfiguration<{ content: string }>) {
  return useSWR<{ content: string }>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/input` : null, fetcher, activeConfig(active, config))
}
export function useRunOutput(charter: string, runId: string, active = false, config?: SWRConfiguration<{ content: string }>) {
  return useSWR<{ content: string }>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/output` : null, fetcher, activeConfig(active, config))
}
export function useRunSession(charter: string, runId: string, active = false, config?: SWRConfiguration<SessionData>) {
  return useSWR<SessionData>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/session` : null, fetcher, activeConfig(active, config))
}
export function useRunSessionMd(charter: string, runId: string, file: 'blackboard' | 'info', active = false, config?: SWRConfiguration<{ content: string }>) {
  return useSWR<{ content: string }>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/session/${file}` : null, fetcher, activeConfig(active, config))
}
export interface ChartersQuery { page?: number; page_size?: number }
export function useCharters(query: ChartersQuery = {}, config?: SWRConfiguration<PaginatedResponse<CharterSummary>>) { return useSWR<PaginatedResponse<CharterSummary>>(queryKey('/charters', { ...query }), fetcher, collectionConfig(config)) }
export interface ProjectsQuery { page?: number; page_size?: number }
export function useProjects(query: ProjectsQuery = {}, config?: SWRConfiguration<PaginatedResponse<ProjectSummary>>) {
  return useSWR<PaginatedResponse<ProjectSummary>>(queryKey('/projects', { ...query }), fetcher, collectionConfig(config))
}
export function useCharterDetail(name: string, config?: SWRConfiguration<CharterDetail>) { return useSWR<CharterDetail>(name ? `${BASE}/charters/${encodeURIComponent(name)}` : null, fetcher, config) }
export function useAgentDetail(name: string | null, active = false, config?: SWRConfiguration<AgentDefinition>) { return useSWR<AgentDefinition>(name ? `${BASE}/agents/${encodeURIComponent(name)}` : null, fetcher, activeConfig(active, config)) }
export function useRunCharterYaml(charter: string, runId: string, active = false, config?: SWRConfiguration<{ content: string; commit: string | null; isHistorical: boolean }>) {
  return useSWR<{ content: string; commit: string | null; isHistorical: boolean }>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/charter-yaml` : null, fetcher, activeConfig(active, config))
}
export function useRunTasks(charter: string, runId: string, active = false, config?: SWRConfiguration<TaskLedger>) { return useSWR<TaskLedger>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/tasks` : null, fetcher, activeConfig(active, config)) }
export function useCharterStepStats(charter: string, config?: SWRConfiguration<CharterStats>) { return useSWR<CharterStats>(charter ? `${BASE}/charters/${encodeURIComponent(charter)}/step-stats` : null, fetcher, config) }
export function useRunAgents(charter: string, runId: string, active = false, config?: SWRConfiguration<{ agents: AgentSession[] }>) { return useSWR<{ agents: AgentSession[] }>(charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/agents` : null, fetcher, activeConfig(active, config)) }
export function useRunAgent(charter: string, runId: string, cname: string | null, active = false, config?: SWRConfiguration<AgentSession>) { return useSWR<AgentSession>(charter && runId && cname ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/agents/${encodeURIComponent(cname)}` : null, fetcher, activeConfig(active, config)) }
const RUNTIME_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/

function runtimeCsrf(): string {
  const value = document.cookie.split('; ').find((item) => item.startsWith('hangar_runtime_csrf='))?.slice('hangar_runtime_csrf='.length)
  if (!value) throw new ApiError(401, 'CSRF session is unavailable')
  return decodeURIComponent(value)
}

async function runtimeRequest<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: 'same-origin' })
  let body: unknown
  try { body = await response.clone().json() as unknown } catch { body = undefined }
  if (!response.ok) throw new ApiError(response.status, conciseErrorMessage(response.status, response.statusText, body), body)
  return response.json() as Promise<T>
}

async function capabilityFetcher(url: string): Promise<RuntimeCapability> {
  return fetcherWithInit<RuntimeCapability>(url, {
    credentials: 'same-origin',
    headers: { [RUNTIME_BOOTSTRAP_HEADER]: RUNTIME_BOOTSTRAP_VALUE },
  })
}

export async function fetcherWithInit<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) {
    let body: unknown
    try {
      const text = await response.text()
      if (text) {
        try { body = JSON.parse(text) as unknown } catch {
          if (!response.headers.get('content-type')?.toLowerCase().includes('json')) body = text
        }
      }
    } catch { /* retain generic status */ }
    throw new ApiError(response.status, conciseErrorMessage(response.status, response.statusText, body), body)
  }
  return response.json() as Promise<T>
}

export function useCharterBuilderCapability(config?: SWRConfiguration<RuntimeCapability>) {
  return useSWR<RuntimeCapability>('/api/v0/runtime/charter-builder/capability', capabilityFetcher, { ...config, refreshInterval: 0, revalidateOnFocus: true, revalidateOnReconnect: true })
}

export function useCharterBuilderRequest(requestId: string | null, config?: SWRConfiguration<CharterBuilderRequest>) {
  const key = requestId && RUNTIME_ID.test(requestId) ? `/api/v0/runtime/charter-builder/requests/${encodeURIComponent(requestId)}` : null
  const refreshInterval = requestId ? (config?.refreshInterval ?? 2000) : 0
  return useSWR<CharterBuilderRequest>(key, (url: string) => runtimeRequest<CharterBuilderRequest>(url, { method: 'GET', headers: { [RUNTIME_BOOTSTRAP_HEADER]: RUNTIME_BOOTSTRAP_VALUE } }), { ...config, refreshInterval, revalidateOnFocus: Boolean(refreshInterval), revalidateOnReconnect: Boolean(refreshInterval) })
}

export async function launchCharterBuilder(task: string, idempotencyKey: string): Promise<CharterBuilderRequest> {
  return runtimeRequest<CharterBuilderRequest>('/api/v0/runtime/charter-builder/runs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': runtimeCsrf(), 'idempotency-key': idempotencyKey, [RUNTIME_BOOTSTRAP_HEADER]: RUNTIME_BOOTSTRAP_VALUE }, body: JSON.stringify({ task }) })
}

export async function cancelCharterBuilder(requestId: string): Promise<CharterBuilderRequest> {
  if (!RUNTIME_ID.test(requestId)) throw new ApiError(400, 'Invalid request ID')
  return runtimeRequest<CharterBuilderRequest>(`/api/v0/runtime/charter-builder/requests/${encodeURIComponent(requestId)}`, { method: 'DELETE', headers: { 'x-csrf-token': runtimeCsrf(), [RUNTIME_BOOTSTRAP_HEADER]: RUNTIME_BOOTSTRAP_VALUE }, body: undefined })
}

export function useModelStats(window?: DashboardWindow, config?: SWRConfiguration<ModelStats>): ReturnType<typeof useSWR<ModelStats>>
export function useModelStats(config?: SWRConfiguration<ModelStats>): ReturnType<typeof useSWR<ModelStats>>
export function useModelStats(windowOrConfig?: DashboardWindow | SWRConfiguration<ModelStats>, config?: SWRConfiguration<ModelStats>) {
  const selectedWindow = isDashboardWindow(windowOrConfig) ? windowOrConfig : undefined
  const swrConfig = selectedWindow === undefined ? windowOrConfig as SWRConfiguration<ModelStats> | undefined : config
  const key = selectedWindow === undefined || selectedWindow === 14 ? `${BASE}/model-stats` : queryKey('/model-stats', { window: selectedWindow })
  return useSWR<ModelStats>(key, fetcher, collectionConfig(swrConfig))
}
