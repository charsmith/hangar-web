export const RUNTIME_BOOTSTRAP_HEADER = 'x-hangar-runtime-bootstrap' as const
export const RUNTIME_BOOTSTRAP_VALUE = '1' as const

export type RuntimeCapabilityState = 'disabled' | 'unconfigured' | 'unavailable' | 'available'

export interface RuntimeCapability {
  available: boolean
  state: RuntimeCapabilityState
}

export type RuntimeRequestState = 'queued' | 'running' | 'succeeded' | 'failed' | 'killed' | 'cancellation_requested'

export interface CharterBuilderRequest {
  request_id: string
  charter: 'charter-builder'
  state: RuntimeRequestState
  runner_ready: boolean
}
