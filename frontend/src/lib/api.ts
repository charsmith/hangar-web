'use client'

import useSWR, { type SWRConfiguration } from 'swr'
import type { DashboardStats, PaginatedRuns, RunDetail, RunOutcome, SessionData } from './types/run'
import type { CharterSummary, CharterDetail, AgentDefinition } from './types/charter'

const BASE = '/api/v0'

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    throw new Error(`${res.status}: ${text}`)
  }
  return res.json() as Promise<T>
}

// --- Stats ---

export function useStats(config?: SWRConfiguration) {
  return useSWR<DashboardStats>(`${BASE}/stats`, fetcher, {
    refreshInterval: 30_000,
    ...config,
  })
}

// --- Runs ---

export interface RunsQuery {
  charter?: string
  search?: string
  outcome?: RunOutcome
  limit?: number
  offset?: number
}

function runsKey(query: RunsQuery): string {
  const params = new URLSearchParams()
  if (query.charter) params.set('charter', query.charter)
  if (query.search) params.set('search', query.search)
  if (query.outcome) params.set('outcome', query.outcome)
  if (query.limit != null) params.set('limit', String(query.limit))
  if (query.offset != null) params.set('offset', String(query.offset))
  const qs = params.toString()
  return `${BASE}/runs${qs ? `?${qs}` : ''}`
}

export function useRuns(query: RunsQuery = {}, config?: SWRConfiguration) {
  return useSWR<PaginatedRuns>(runsKey(query), fetcher, config)
}

export function useRunDetail(charter: string, runId: string, config?: SWRConfiguration) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}` : null
  return useSWR<RunDetail>(key, fetcher, config)
}

export function useRunInput(charter: string, runId: string, config?: SWRConfiguration) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}/input` : null
  return useSWR<{ content: string }>(key, fetcher, config)
}

export function useRunOutput(charter: string, runId: string, config?: SWRConfiguration) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}/output` : null
  return useSWR<{ content: string }>(key, fetcher, config)
}

export function useRunSession(charter: string, runId: string, config?: SWRConfiguration) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}/session` : null
  return useSWR<SessionData>(key, fetcher, config)
}

export function useRunSessionMd(
  charter: string,
  runId: string,
  file: 'blackboard' | 'info',
  config?: SWRConfiguration
) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}/session/${file}` : null
  return useSWR<{ content: string }>(key, fetcher, config)
}

// --- Charters ---

export function useCharters(config?: SWRConfiguration) {
  return useSWR<CharterSummary[]>(`${BASE}/charters`, fetcher, config)
}

export function useCharterDetail(name: string, config?: SWRConfiguration) {
  const key = name ? `${BASE}/charters/${name}` : null
  return useSWR<CharterDetail>(key, fetcher, config)
}

export function useAgentDetail(name: string | null, config?: SWRConfiguration) {
  const key = name ? `${BASE}/agents/${name}` : null
  return useSWR<AgentDefinition>(key, fetcher, config)
}

export function useRunCharterYaml(charter: string, runId: string, config?: SWRConfiguration) {
  const key = charter && runId ? `${BASE}/runs/${charter}/${runId}/charter-yaml` : null
  return useSWR<{ content: string; commit: string | null; isHistorical: boolean }>(key, fetcher, config)
}
