import 'server-only'
import fs from 'fs'
import path from 'path'
import { assertSafeComponent, resolveExistingContainedPath, resolveRunDir, PathSafetyError } from './pathSafety'
import type {
  AgentSession,
  ParsedMessage,
  ParsedUserMessage,
  ParsedAssistantMessage,
  ParsedToolResultMessage,
  ParsedCustomMessage,
  TextBlock,
  ThinkingBlock,
  ToolCallBlock,
  ToolResultBlock,
} from '../types/session'

// ─── Internal types ────────────────────────────────────────────────────────

interface ManifestMember {
  cname: string
  agent: string
  role: string
  model?: string | null
  session_file?: string
  started?: string
}

interface ManifestLike {
  members: ManifestMember[]
}

// ─── Constants ─────────────────────────────────────────────────────────────

const SKIPPED_TYPES = new Set(['session', 'model_change', 'thinking_level_change'])

// ─── Helpers ───────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Return role, handling both flat and nested pi format */
function getMessageRole(entry: Record<string, unknown>): string | null {
  // Nested pi format: entry.message.role
  if (isRecord(entry.message)) {
    const role = (entry.message as Record<string, unknown>).role
    return typeof role === 'string' ? role : null
  }
  // Flat format: entry.role
  return typeof entry.role === 'string' ? entry.role : null
}

/** Return content, handling both flat and nested pi format */
function getMessageContent(entry: Record<string, unknown>): unknown {
  if (isRecord(entry.message)) {
    return (entry.message as Record<string, unknown>).content
  }
  return entry.content
}

/** Return timestamp, handling both flat and nested pi format */
function getMessageTimestamp(entry: Record<string, unknown>): unknown {
  if (isRecord(entry.message)) {
    return (entry.message as Record<string, unknown>).timestamp
  }
  return entry.timestamp
}

/** Return model/stopReason from nested or flat format */
function getMessageMeta(
  entry: Record<string, unknown>
): { model?: string; stopReason?: string } {
  const src = isRecord(entry.message) ? (entry.message as Record<string, unknown>) : entry
  return {
    model: typeof src.model === 'string' ? src.model : undefined,
    stopReason: typeof src.stopReason === 'string' ? src.stopReason : undefined,
  }
}

function parseTextBlocks(content: unknown): TextBlock[] {
  if (!Array.isArray(content)) return []
  const result: TextBlock[] = []
  for (const b of content) {
    if (isRecord(b) && b.type === 'text' && typeof b.text === 'string') {
      result.push({ type: 'text', text: b.text })
    }
  }
  return result
}

function parseAssistantContent(content: unknown): (TextBlock | ThinkingBlock | ToolCallBlock)[] {
  if (!Array.isArray(content)) return []
  const result: (TextBlock | ThinkingBlock | ToolCallBlock)[] = []
  for (const block of content) {
    if (!isRecord(block)) continue
    if (block.type === 'text' && typeof block.text === 'string') {
      result.push({ type: 'text', text: block.text })
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      result.push({ type: 'thinking', thinking: block.thinking })
    } else if (
      block.type === 'toolCall' &&
      typeof block.id === 'string' &&
      typeof block.name === 'string'
    ) {
      result.push({
        type: 'toolCall',
        id: block.id,
        name: block.name,
        arguments: isRecord(block.arguments) ? block.arguments : {},
      })
    }
  }
  return result
}

function parseToolResultContent(content: unknown, truncateAt: number): ToolResultBlock[] {
  if (!Array.isArray(content)) return []
  const blocks: ToolResultBlock[] = content
    .filter((b): b is Record<string, unknown> => isRecord(b) && typeof b.text === 'string')
    .map((b) => ({ text: b.text as string }))

  const totalLength = blocks.reduce((sum, b) => sum + b.text.length, 0)
  if (totalLength > truncateAt) {
    const combined = blocks.map((b) => b.text).join('')
    const truncated = combined.slice(0, truncateAt)
    return [{ text: truncated + '\n…[truncated]' }]
  }
  return blocks
}

function entryToMessage(
  entry: Record<string, unknown>,
  truncateAt: number
): ParsedMessage | null {
  const type = entry.type as string

  // custom_message always uses outer structure
  if (type === 'custom_message') {
    if (typeof entry.customType !== 'string') return null
    return {
      role: 'custom',
      customType: entry.customType,
      content: typeof entry.content === 'string' ? entry.content : '',
      display: Boolean(entry.display),
      details: isRecord(entry.details) ? (entry.details as Record<string, unknown>) : undefined,
      timestamp:
        typeof entry.timestamp === 'string'
          ? entry.timestamp
          : String(entry.timestamp ?? ''),
    } satisfies ParsedCustomMessage
  }

  if (type === 'toolResult') {
    return {
      role: 'toolResult',
      toolCallId: typeof entry.toolCallId === 'string' ? entry.toolCallId : '',
      toolName: typeof entry.toolName === 'string' ? entry.toolName : '',
      content: parseToolResultContent(entry.content, truncateAt),
      isError: Boolean(entry.isError),
      timestamp:
        typeof entry.timestamp === 'number'
          ? entry.timestamp
          : Number(entry.timestamp ?? 0),
    } satisfies ParsedToolResultMessage
  }

  if (type === 'message') {
    const role = getMessageRole(entry)
    const content = getMessageContent(entry)
    const ts = getMessageTimestamp(entry)
    const timestamp = typeof ts === 'number' ? ts : Number(ts ?? 0)

    if (role === 'user') {
      const userContent: string | TextBlock[] =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? parseTextBlocks(content)
            : ''
      return {
        role: 'user',
        content: userContent,
        timestamp,
      } satisfies ParsedUserMessage
    }

    if (role === 'assistant') {
      const { model, stopReason } = getMessageMeta(entry)
      return {
        role: 'assistant',
        content: parseAssistantContent(content),
        model,
        stopReason,
        timestamp,
      } satisfies ParsedAssistantMessage
    }
  }

  return null
}

// ─── Exported API ─────────────────────────────────────────────────────────

/**
 * Resolve a session file path, falling back to PI_SESSIONS_DIR if needed.
 */
export function resolveSessionFilePath(sessionFilePath: string): string | null {
  if (typeof sessionFilePath !== 'string' || sessionFilePath.includes('\\0') || sessionFilePath.includes('\0')) return null
  if (fs.existsSync(sessionFilePath)) {
    try { if (fs.lstatSync(sessionFilePath).isSymbolicLink()) return null } catch { return null }
    return sessionFilePath
  }
  const sessionsDir = process.env.PI_SESSIONS_DIR
  if (sessionsDir) {
    const marker = '/sessions/'
    const idx = sessionFilePath.indexOf(marker)
    if (idx !== -1) {
      const suffix = sessionFilePath.slice(idx + marker.length)
      if (path.isAbsolute(suffix) || suffix.split('/').some((part) => part === '..' || part === '')) return null
      const candidate = path.resolve(sessionsDir, suffix)
      const relative = path.relative(path.resolve(sessionsDir), candidate)
      if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return null
      try { if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) return null } catch { return null }
      return candidate
    }
  }
  return sessionFilePath
}

/**
 * Parse a JSONL session file into an ordered array of ParsedMessages.
 *
 * Supports both the flat fixture format and the real pi nested format.
 * Uses a parentId tree-walk to produce root-first message ordering,
 * with a linear fallback when the tree walk yields fewer than 2 entries.
 */
export function parseSessionFile(
  filePath: string,
  truncateAt = 2000
): { messages: ParsedMessage[]; entryCount: number } {
  let fileContent: string
  try {
    fileContent = fs.readFileSync(filePath, 'utf-8')
  } catch {
    return { messages: [], entryCount: 0 }
  }

  const lines = fileContent.split('\n').filter((l) => l.trim() !== '')
  const entries: Record<string, unknown>[] = []
  for (const line of lines) {
    try {
      const parsed: unknown = JSON.parse(line)
      if (isRecord(parsed)) entries.push(parsed)
    } catch {
      // silently skip malformed lines
    }
  }

  const entryCount = entries.length
  if (entryCount === 0) return { messages: [], entryCount: 0 }

  // Build id→entry map
  const idMap = new Map<string, Record<string, unknown>>()
  for (const entry of entries) {
    if (typeof entry.id === 'string') {
      idMap.set(entry.id, entry)
    }
  }

  // Walk parentId chain from last entry (leaf) back to root
  const leaf = entries[entries.length - 1]
  const chain: Record<string, unknown>[] = []
  const visited = new Set<string>()
  let current: Record<string, unknown> | undefined = leaf

  while (current !== undefined) {
    const id = typeof current.id === 'string' ? current.id : undefined
    if (id !== undefined) {
      if (visited.has(id)) break // cycle guard
      visited.add(id)
    }
    chain.push(current)
    const parentId =
      typeof current.parentId === 'string' ? current.parentId : null
    if (!parentId) break
    current = idMap.get(parentId)
  }

  // Reverse: root-first order
  chain.reverse()

  // Fallback to linear order if chain is too short
  const orderedEntries =
    chain.length < 2 && entries.length > 1 ? entries : chain

  // Convert entries to ParsedMessages, skipping metadata-only entry types
  const messages: ParsedMessage[] = []
  for (const entry of orderedEntries) {
    const type = entry.type as string
    if (SKIPPED_TYPES.has(type)) continue
    const msg = entryToMessage(entry, truncateAt)
    if (msg !== null) messages.push(msg)
  }

  return { messages, entryCount }
}

/**
 * Build AgentSession[] from a manifest-like object (pre-loaded by the caller).
 * Members without session_file or with unresolvable paths are silently skipped.
 */
/**
 * Aggregate usage costs from all readable member session JSONL files.
 * Returns undefined when no member file provides a usable cost; an empty
 * readable file is authoritative and returns zero. Paths are resolved once
 * and duplicate member references are only read once.
 */
export function getMemberSessionCosts(
  manifest: ManifestLike,
  sessionDir?: string
): Map<string, number | undefined> {
  const seen = new Set<string>()
  const costs = new Map<string, number | undefined>()

  for (const member of manifest.members) {
    if (!isRecord(member) || typeof member.session_file !== 'string') continue
    const raw = member.session_file
    if (raw.includes('\0') || raw.includes('\\0')) continue
    let candidate: string
    if (path.isAbsolute(raw)) {
      const resolved = resolveSessionFilePath(raw)
      if (!resolved) continue
      candidate = resolved
    } else {
      if (!sessionDir || raw.split(/[\\\\/]+/).some((part) => part === '..' || part === '')) continue
      candidate = path.resolve(sessionDir, raw)
      const relative = path.relative(path.resolve(sessionDir), candidate)
      if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue
      const resolved = resolveSessionFilePath(candidate)
      if (!resolved) continue
      candidate = resolved
    }
    if (seen.has(candidate)) continue
    seen.add(candidate)

    let content: string
    try {
      if (fs.lstatSync(candidate).isSymbolicLink()) continue
      content = fs.readFileSync(candidate, 'utf8')
    } catch {
      continue
    }
    const identity = typeof member.cname === 'string' && member.cname !== '' ? member.cname : member.agent
    if (content.trim() === '') {
      if (identity) costs.set(identity, 0)
      continue
    }
    let total = 0
    let foundCost = false
    for (const line of content.split('\n')) {
      if (line.trim() === '') continue
      let parsed: unknown
      try { parsed = JSON.parse(line) as unknown } catch { continue }
      if (!isRecord(parsed) || parsed.type !== 'message' || !isRecord(parsed.message)) continue
      const usage = parsed.message.usage
      if (!isRecord(usage) || !isRecord(usage.cost)) continue
      const cost = usage.cost.total
      if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) continue
        total += cost
      foundCost = true
    }
    if (identity && foundCost) costs.set(identity, total)
  }
  return costs
}

export function aggregateSessionCosts(
  manifest: ManifestLike,
  sessionDir?: string
): number | undefined {
  const costs = getMemberSessionCosts(manifest, sessionDir)
  if (costs.size === 0) return undefined
  return [...costs.values()].reduce((sum: number, value: number | undefined) => sum + (value ?? 0), 0)
}

export function getAgentSessions(
  manifest: ManifestLike,
  truncateAt = 2000
): AgentSession[] {
  const sessions: AgentSession[] = []
  for (const member of manifest.members) {
    if (!member.session_file) continue
    const resolvedPath = resolveSessionFilePath(member.session_file)
    if (!resolvedPath || !fs.existsSync(resolvedPath)) continue
    const { messages, entryCount } = parseSessionFile(resolvedPath, truncateAt)
    sessions.push({
      cname: member.cname,
      agentName: member.agent,
      role: member.role,
      model: member.model ?? null,
      messages,
      entryCount,
    })
  }
  return sessions
}

/**
 * Load a single agent's session by charter/runId/cname.
 * Reads the session/manifest.json from AGENT_TEAMS_DIR.
 */
export function getAgentSession(
  charter: string,
  runId: string,
  cname: string,
  truncateAt = 5000
): AgentSession | null {
  const teamsDir = process.env.AGENT_TEAMS_DIR ?? '/data/agent-teams'
  let manifestPath: string
  try { manifestPath = resolveExistingContainedPath(resolveRunDir(teamsDir, charter, runId), ['session', 'manifest.json']) } catch (error) {
    if (error instanceof PathSafetyError) return null
    return null
  }

  let manifestRaw: unknown
  try {
    manifestRaw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as unknown
  } catch {
    return null
  }

  if (!isRecord(manifestRaw) || !Array.isArray(manifestRaw.members)) return null

  try { assertSafeComponent(cname, 'agent name') } catch { return null }
  const members = manifestRaw.members as ManifestMember[]
  const member = members.find((m) => m.cname === cname && typeof m.cname === 'string')
  if (!member?.session_file) return null

  const sessionDir = path.dirname(manifestPath)
  const rawSessionPath = member.session_file
  if (path.isAbsolute(rawSessionPath)) {
    const legacyPath = resolveSessionFilePath(rawSessionPath)
    if (!legacyPath || !fs.existsSync(legacyPath)) return null
    try { if (fs.lstatSync(legacyPath).isSymbolicLink()) return null } catch { return null }
    const { messages, entryCount } = parseSessionFile(legacyPath, truncateAt)
    return { cname: member.cname, agentName: member.agent, role: member.role, model: member.model ?? null, messages, entryCount }
  }
  if (rawSessionPath.split(/[\\\\/]+/).some((part) => part === '..' || part === '')) return null
  const resolvedPath = path.resolve(sessionDir, rawSessionPath)
  const relative = path.relative(sessionDir, resolvedPath)
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return null
  try { if (fs.lstatSync(resolvedPath).isSymbolicLink()) return null } catch { return null }
  if (!fs.existsSync(resolvedPath)) return null

  const { messages, entryCount } = parseSessionFile(resolvedPath, truncateAt)
  return {
    cname: member.cname,
    agentName: member.agent,
    role: member.role,
    model: member.model ?? null,
    messages,
    entryCount,
  }
}
