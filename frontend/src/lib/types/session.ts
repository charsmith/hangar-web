// No 'server-only' — shared types used by both server and client

export interface TextBlock {
  type: 'text'
  text: string
}

export interface ThinkingBlock {
  type: 'thinking'
  thinking: string
}

export interface ToolCallBlock {
  type: 'toolCall'
  id: string
  name: string
  arguments: Record<string, unknown>
}

// NO type field — only text
export interface ToolResultBlock {
  text: string
}

export interface ParsedUserMessage {
  role: 'user'
  content: string | TextBlock[]
  timestamp: number
}

export interface ParsedAssistantMessage {
  role: 'assistant'
  content: (TextBlock | ThinkingBlock | ToolCallBlock)[]
  model?: string
  usage?: { input: number; output: number; cost?: { total: number } }
  stopReason?: string
  timestamp: number
}

export interface ParsedToolResultMessage {
  role: 'toolResult'
  toolCallId: string
  toolName: string
  content: ToolResultBlock[]
  isError: boolean
  timestamp: number
}

export interface ParsedCustomMessage {
  role: 'custom'
  customType: string
  content: string
  display: boolean
  details?: Record<string, unknown>
  timestamp: string // ISO string
}

export type ParsedMessage =
  | ParsedUserMessage
  | ParsedAssistantMessage
  | ParsedToolResultMessage
  | ParsedCustomMessage

export interface AgentSession {
  cname: string
  agentName: string
  role: string
  model: string | null
  messages: ParsedMessage[]
  entryCount: number
}

// AgentSummary is used by AgentChatTabs (precomputed count, no full messages array)
export interface AgentSummary {
  cname: string
  agentName: string
  role: string
  model: string | null
  messageCount: number
}
