'use client'
import useSWR, { type SWRConfiguration } from 'swr'
import type {
  DashboardStats,
  DisplayStatus,
  ModelStats,
  PaginatedResponse,
  RunDetail,
  RunSummary,
  SessionData,
} from './types/run'
import type { TaskLedger, CharterStats } from './types/task'
import type { AgentDefinition, CharterDetail, CharterSummary } from './types/charter'
import type { AgentSession } from './types/session'
import type { RunCommits, CommitDetailEnvelope } from './types/commits'
const BASE = '/api/v0'
export const ACTIVE_POLL_INTERVAL_MS = 5_000
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}
async function fetcher<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    const text = await response.text().catch(() => response.statusText)
    throw new ApiError(response.status, text)
  }
  return response.json() as Promise<T>
}
export function refreshWhileActive(latest?: Pick<RunDetail, 'status'>): number {
  return !latest || latest.status === 'starting' || latest.status === 'running'
    ? ACTIVE_POLL_INTERVAL_MS
    : 0
}
export function useStats(config?: SWRConfiguration<DashboardStats>) {
  return useSWR<DashboardStats>(`${BASE}/stats`, fetcher, config)
}
export interface RunsQuery {
  charter?: string
  search?: string
  status?: DisplayStatus
  page?: number
  page_size?: number
}
function queryKey(pathname: string, query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value))
  const value = params.toString()
  return `${BASE}${pathname}${value ? `?${value}` : ''}`
}
export function useRuns(
  query: RunsQuery = {},
  config?: SWRConfiguration<PaginatedResponse<RunSummary>>
) {
  return useSWR<PaginatedResponse<RunSummary>>(queryKey('/runs', { ...query }), fetcher, {
    refreshInterval: (latest) => latest?.items.some((run) => run.status === 'starting' || run.status === 'running') ? ACTIVE_POLL_INTERVAL_MS : 0,
    ...config,
  })
}
export function useRunDetail(charter: string, runId: string, config?: SWRConfiguration<RunDetail>) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}` : null
  return useSWR<RunDetail>(key, fetcher, {
    refreshInterval: refreshWhileActive,
    shouldRetryOnError: (error: Error) => error instanceof ApiError && error.status === 404,
    ...config,
  })
}
export function useCommitDetail(charter: string, runId: string, hash: string | null, worktree: number | null, config?: SWRConfiguration<CommitDetailEnvelope>) {
  const valid = hash !== null && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(hash) && Number.isInteger(worktree) && worktree !== null && worktree >= 0
  const key = valid ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/commits/${encodeURIComponent(hash)}?worktree=${worktree}` : null
  return useSWR<CommitDetailEnvelope>(key, fetcher, config)
}
export interface RunCommitsQuery { page?: number; page_size?: number }
export function useRunCommits(charter: string, runId: string, active = false, config?: SWRConfiguration<RunCommits> & RunCommitsQuery) {
  const params = new URLSearchParams()
  if (config?.page !== undefined) params.set('page', String(config.page))
  if (config?.page_size !== undefined) params.set('page_size', String(config.page_size))
  const query = params.toString()
  const key = charter && runId ? `${BASE}/runs/${encodeURIComponent(charter)}/${encodeURIComponent(runId)}/commits${query ? `?${query}` : ''}` : null
  return useSWR<RunCommits>(key, fetcher, activeConfig(active, config))
}
export function useRunInput(
  charter: string,
  runId: string,
  config?: SWRConfiguration<{ content: string }>
) {
  return useSWR<{ content: string }>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/input` : null,
    fetcher,
    config
  )
}
export function useRunOutput(
  charter: string,
  runId: string,
  config?: SWRConfiguration<{ content: string }>
) {
  return useSWR<{ content: string }>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/output` : null,
    fetcher,
    config
  )
}
function activeConfig<T>(active: boolean, config?: SWRConfiguration<T>): SWRConfiguration<T> {
  return {
    refreshInterval: active ? ACTIVE_POLL_INTERVAL_MS : 0,
    shouldRetryOnError: active,
    errorRetryInterval: ACTIVE_POLL_INTERVAL_MS,
    revalidateOnFocus: active,
    ...config,
  }
}
export function useRunSession(
  charter: string,
  runId: string,
  active = false,
  config?: SWRConfiguration<SessionData>
) {
  return useSWR<SessionData>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/session` : null,
    fetcher,
    activeConfig(active, config)
  )
}
export function useRunSessionMd(
  charter: string,
  runId: string,
  file: 'blackboard' | 'info',
  active = false,
  config?: SWRConfiguration<{ content: string }>
) {
  return useSWR<{ content: string }>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/session/${file}` : null,
    fetcher,
    activeConfig(active, config)
  )
}
export interface ChartersQuery {
  page?: number
  page_size?: number
}
export function useCharters(
  query: ChartersQuery = {},
  config?: SWRConfiguration<PaginatedResponse<CharterSummary>>
) {
  return useSWR<PaginatedResponse<CharterSummary>>(
    queryKey('/charters', { ...query }),
    fetcher,
    config
  )
}
export function useCharterDetail(name: string, config?: SWRConfiguration<CharterDetail>) {
  return useSWR<CharterDetail>(name ? `${BASE}/charters/${name}` : null, fetcher, config)
}
export function useAgentDetail(name: string | null, config?: SWRConfiguration<AgentDefinition>) {
  return useSWR<AgentDefinition>(name ? `${BASE}/agents/${name}` : null, fetcher, config)
}
export function useRunCharterYaml(
  charter: string,
  runId: string,
  config?: SWRConfiguration<{ content: string; commit: string | null; isHistorical: boolean }>
) {
  return useSWR<{ content: string; commit: string | null; isHistorical: boolean }>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/charter-yaml` : null,
    fetcher,
    config
  )
}
export function useRunTasks(
  charter: string,
  runId: string,
  active = false,
  config?: SWRConfiguration<TaskLedger>
) {
  return useSWR<TaskLedger>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/tasks` : null,
    fetcher,
    activeConfig(active, config)
  )
}
export function useCharterStepStats(
  charter: string,
  config?: SWRConfiguration<CharterStats>
) {
  return useSWR<CharterStats>(
    charter ? `${BASE}/charters/${charter}/step-stats` : null,
    fetcher,
    config
  )
}
export function useRunAgents(
  charter: string,
  runId: string,
  active = false,
  config?: SWRConfiguration<{ agents: AgentSession[] }>
) {
  return useSWR<{ agents: AgentSession[] }>(
    charter && runId ? `${BASE}/runs/${charter}/${runId}/agents` : null,
    fetcher,
    activeConfig(active, config)
  )
}
export function useRunAgent(
  charter: string,
  runId: string,
  cname: string | null,
  active = false,
  config?: SWRConfiguration<AgentSession>
) {
  return useSWR<AgentSession>(
    charter && runId && cname ? `${BASE}/runs/${charter}/${runId}/agents/${cname}` : null,
    fetcher,
    activeConfig(active, config)
  )
}

export function useModelStats(config?: SWRConfiguration<ModelStats>) {
  return useSWR<ModelStats>(`${BASE}/model-stats`, fetcher, config)
}
