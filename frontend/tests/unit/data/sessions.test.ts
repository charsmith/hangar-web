/**
 * Tests for src/lib/data/sessions.ts
 * RED phase — the module does not exist yet, all tests will fail.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const fixtureRoot = path.resolve(__dirname, '../../fixtures/sessions')

const originalEnv = { ...process.env }
let root: string

beforeEach(() => {
  vi.resetModules()
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hangar-sessions-test-'))
  process.env.AGENT_TEAMS_DIR = root
  delete process.env.PI_SESSIONS_DIR
})

afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function sessions() {
  return import('@/lib/data/sessions') as Promise<Record<string, (...args: unknown[]) => unknown>>
}

// ─── resolveSessionFilePath ────────────────────────────────────────────────

describe('resolveSessionFilePath', () => {
  it('returns the original path when the file exists on disk', async () => {
    const file = path.join(root, 'my-session.jsonl')
    fs.writeFileSync(file, '')
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath(file)).toBe(file)
  })

  it('falls back to PI_SESSIONS_DIR when original path does not exist and env var is set', async () => {
    const piDir = path.join(root, 'pi-sessions')
    const slug = '--slug--'
    const filename = 'file.jsonl'
    const fallbackFile = path.join(piDir, slug, filename)
    fs.mkdirSync(path.join(piDir, slug), { recursive: true })
    fs.writeFileSync(fallbackFile, '')
    process.env.PI_SESSIONS_DIR = piDir

    const originalPath = `/home/user/.config/pi/sessions/${slug}/${filename}`
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath(originalPath)).toBe(fallbackFile)
  })

  it('returns original path unchanged when PI_SESSIONS_DIR is unset and file does not exist', async () => {
    delete process.env.PI_SESSIONS_DIR
    const originalPath = '/nonexistent/sessions/abc/chat.jsonl'
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath(originalPath)).toBe(originalPath)
  })

  it('returns original path when path has no /sessions/ marker and PI_SESSIONS_DIR is set', async () => {
    const piDir = path.join(root, 'pi-sessions')
    process.env.PI_SESSIONS_DIR = piDir

    const originalPath = '/tmp/weirdpath/file.jsonl'
    const { resolveSessionFilePath } = await sessions()
    // No /sessions/ marker — cannot extract slug, cannot remap
    expect(resolveSessionFilePath(originalPath)).toBe(originalPath)
  })

  it('prefers direct file existence over PI_SESSIONS_DIR fallback', async () => {
    const piDir = path.join(root, 'pi-sessions')
    const slug = 'my-session'
    const filename = 'chat.jsonl'
    // Create both: the original and the fallback
    const originalPath = path.join(root, 'actual', filename)
    fs.mkdirSync(path.dirname(originalPath), { recursive: true })
    fs.writeFileSync(originalPath, '')
    const fallback = path.join(piDir, slug, filename)
    fs.mkdirSync(path.dirname(fallback), { recursive: true })
    fs.writeFileSync(fallback, 'fallback content')
    process.env.PI_SESSIONS_DIR = piDir

    const { resolveSessionFilePath } = await sessions()
    // File exists at originalPath → no fallback needed
    expect(resolveSessionFilePath(originalPath)).toBe(originalPath)
  })
})

// ─── Malformed JSONL tolerance ────────────────────────────────────────────

describe('malformed JSONL tolerance', () => {
  it('silently skips malformed lines and returns only parseable entries', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(fixtureRoot, 'malformed-line.jsonl')) as {
      messages: unknown[]
      entryCount: number
    }
    // 3 lines in file, 1 malformed → 2 parseable
    expect(result.entryCount).toBe(2)
    expect(result.messages.length).toBeGreaterThan(0)
  })

  it('returns empty messages array for an empty JSONL file', async () => {
    const emptyFile = path.join(root, 'empty.jsonl')
    fs.writeFileSync(emptyFile, '')
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(emptyFile) as { messages: unknown[]; entryCount: number }
    expect(result.messages).toEqual([])
    expect(result.entryCount).toBe(0)
  })
})

// ─── Tree-walk ordering ────────────────────────────────────────────────────

describe('tree-walk ordering', () => {
  it('parses a linear user→assistant sequence in root-first order', async () => {
    const file = path.join(root, 'linear.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          id: 'e1',
          parentId: null,
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'Hi' }],
          timestamp: 1000,
        }),
        JSON.stringify({
          id: 'e2',
          parentId: 'e1',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello' }],
          model: 'test-model',
          stopReason: 'end_turn',
          timestamp: 2000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as { messages: Array<{ role: string }> }
    expect(result.messages[0].role).toBe('user')
    expect(result.messages[1].role).toBe('assistant')
  })

  it('walks parentId chain from leaf to root, returns messages root-first', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(fixtureRoot, 'simple.jsonl')) as {
      messages: Array<{ role: string }>
    }
    // simple.jsonl: user → assistant → toolResult → custom_message
    expect(result.messages[0].role).toBe('user')
    expect(result.messages[1].role).toBe('assistant')
    expect(result.messages[2].role).toBe('toolResult')
    expect(result.messages[3].role).toBe('custom')
  })

  it('includes custom_message entries at correct position in chain', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(fixtureRoot, 'simple.jsonl')) as {
      messages: Array<{ role: string; customType?: string }>
    }
    const custom = result.messages.find((m) => m.role === 'custom')
    expect(custom).toBeDefined()
    expect(custom?.customType).toBe('agent_event')
  })

  it('falls back to linear order when tree-walk yields fewer than 2 messages but file has multiple entries', async () => {
    const { parseSessionFile } = await sessions()
    // detached-leaf.jsonl: 3 entries with no matching parentIds → tree-walk < 2, use linear
    const result = parseSessionFile(path.join(fixtureRoot, 'detached-leaf.jsonl')) as {
      messages: unknown[]
      entryCount: number
    }
    expect(result.entryCount).toBe(3)
    expect(result.messages.length).toBe(3)
  })

  it('cycle guard: stops walking at already-visited id (A.parentId=B, B.parentId=A)', async () => {
    const file = path.join(root, 'cycle.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          id: 'node-a',
          parentId: 'node-b',
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'A' }],
          timestamp: 1000,
        }),
        JSON.stringify({
          id: 'node-b',
          parentId: 'node-a',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'B' }],
          timestamp: 2000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    // Must not hang or throw; returns a finite list
    expect(() => parseSessionFile(file)).not.toThrow()
    const result = parseSessionFile(file) as { messages: unknown[] }
    expect(result.messages.length).toBeGreaterThanOrEqual(1)
  })
})

// ─── Entry types ──────────────────────────────────────────────────────────

describe('entry types', () => {
  it('handles malformed nested and flat message shapes without exposing invalid content', async () => {
    const file = path.join(root, 'shape-edge-cases.jsonl')
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'message', message: { role: 42, content: [] }, timestamp: 1 }),
      JSON.stringify({ type: 'message', role: 42, content: 'ignored', timestamp: 2 }),
      JSON.stringify({ type: 'message', role: 'user', content: 42, timestamp: '3' }),
      JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'unknown' }, { type: 'toolCall', id: 'tool-1', name: 'safe', arguments: [] }] }),
      JSON.stringify({ type: 'message', role: 'assistant', content: 'not-an-array', timestamp: 4 }),
      JSON.stringify({ type: 'message', role: 'user', content: [{ type: 'unknown' }, { type: 'text', text: 'valid' }], timestamp: 5 }),
      JSON.stringify({ type: 'toolResult', content: 'not-an-array', timestamp: '6' }),
      JSON.stringify({ type: 'custom_message', customType: 'edge', content: 42, details: [], timestamp: 7 }),
    ].join('\n'))
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as { messages: unknown[]; entryCount: number }
    expect(result.entryCount).toBe(8)
    expect(result.messages).toHaveLength(6)
  })

  it('skips entries of type session, model_change, thinking_level_change', async () => {
    const file = path.join(root, 'skipped-types.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({ id: 'e1', parentId: null, type: 'session', timestamp: 1000 }),
        JSON.stringify({
          id: 'e2',
          parentId: 'e1',
          type: 'model_change',
          model: 'new-model',
          timestamp: 2000,
        }),
        JSON.stringify({
          id: 'e3',
          parentId: 'e2',
          type: 'thinking_level_change',
          level: 'high',
          timestamp: 3000,
        }),
        JSON.stringify({
          id: 'e4',
          parentId: 'e3',
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'Real message' }],
          timestamp: 4000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as { messages: Array<{ role: string }> }
    // Only the user message should appear — skipped types are excluded
    expect(result.messages).toHaveLength(1)
    expect(result.messages[0].role).toBe('user')
  })

  it('parses toolResult as ParsedToolResultMessage with isError=false', async () => {
    const file = path.join(root, 'tool-result-ok.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          id: 'e1',
          parentId: null,
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'do it' }],
          timestamp: 1000,
        }),
        JSON.stringify({
          id: 'e2',
          parentId: 'e1',
          type: 'toolResult',
          toolCallId: 'tc-1',
          toolName: 'bash',
          content: [{ text: 'output' }],
          isError: false,
          timestamp: 2000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as {
      messages: Array<{ role: string; isError?: boolean }>
    }
    const tr = result.messages.find((m) => m.role === 'toolResult')
    expect(tr).toBeDefined()
    expect(tr?.isError).toBe(false)
  })

  it('parses toolResult with isError=true', async () => {
    const file = path.join(root, 'tool-result-err.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          id: 'e1',
          parentId: null,
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'do it' }],
          timestamp: 1000,
        }),
        JSON.stringify({
          id: 'e2',
          parentId: 'e1',
          type: 'toolResult',
          toolCallId: 'tc-2',
          toolName: 'bash',
          content: [{ text: 'error message' }],
          isError: true,
          timestamp: 2000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as {
      messages: Array<{ role: string; isError?: boolean }>
    }
    const tr = result.messages.find((m) => m.role === 'toolResult')
    expect(tr?.isError).toBe(true)
  })

  it('truncates tool result content at truncateAt limit (content > 2000 chars; verify truncated marker)', async () => {
    const longText = 'x'.repeat(3000)
    const file = path.join(root, 'tool-result-long.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          id: 'e1',
          parentId: null,
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'run' }],
          timestamp: 1000,
        }),
        JSON.stringify({
          id: 'e2',
          parentId: 'e1',
          type: 'toolResult',
          toolCallId: 'tc-long',
          toolName: 'read',
          content: [{ text: longText }],
          isError: false,
          timestamp: 2000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as {
      messages: Array<{
        role: string
        content: Array<{ text: string }>
      }>
    }
    const tr = result.messages.find((m) => m.role === 'toolResult')
    const fullText = tr?.content.map((b) => b.text).join('')
    // Content should be truncated and include a truncation marker
    expect(fullText?.length).toBeLessThan(longText.length)
    expect(fullText).toMatch(/truncat|…|\.\.\.|omitted/i)
  })

  it('does NOT truncate content below truncateAt limit', async () => {
    const shortText = 'short output'
    const file = path.join(root, 'tool-result-short.jsonl')
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          id: 'e1',
          parentId: null,
          type: 'message',
          role: 'user',
          content: [{ type: 'text', text: 'run' }],
          timestamp: 1000,
        }),
        JSON.stringify({
          id: 'e2',
          parentId: 'e1',
          type: 'toolResult',
          toolCallId: 'tc-short',
          toolName: 'read',
          content: [{ text: shortText }],
          isError: false,
          timestamp: 2000,
        }),
      ].join('\n')
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as {
      messages: Array<{
        role: string
        content: Array<{ text: string }>
      }>
    }
    const tr = result.messages.find((m) => m.role === 'toolResult')
    expect(tr?.content[0].text).toBe(shortText)
  })

  it('parses assistant thinking block into ThinkingBlock', async () => {
    const file = path.join(root, 'thinking.jsonl')
    fs.writeFileSync(
      file,
      JSON.stringify({
        id: 'e1',
        parentId: null,
        type: 'message',
        role: 'assistant',
        content: [{ type: 'thinking', thinking: 'I need to think carefully...' }],
        model: 'claude-opus-4-5',
        stopReason: 'end_turn',
        timestamp: 1000,
      })
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as {
      messages: Array<{
        role: string
        content: Array<{ type: string; thinking?: string }>
      }>
    }
    const assistant = result.messages.find((m) => m.role === 'assistant')
    const thinkingBlock = assistant?.content.find((b) => b.type === 'thinking')
    expect(thinkingBlock).toBeDefined()
    expect(thinkingBlock?.thinking).toBe('I need to think carefully...')
  })

  it('parses assistant toolCall block into ToolCallBlock', async () => {
    const file = path.join(root, 'tool-call.jsonl')
    fs.writeFileSync(
      file,
      JSON.stringify({
        id: 'e1',
        parentId: null,
        type: 'message',
        role: 'assistant',
        content: [
          {
            type: 'toolCall',
            id: 'tc-abc',
            name: 'bash',
            arguments: { command: 'ls -la' },
          },
        ],
        model: 'claude-opus-4-5',
        stopReason: 'tool_use',
        timestamp: 1000,
      })
    )
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as {
      messages: Array<{
        role: string
        content: Array<{ type: string; id?: string; name?: string; arguments?: unknown }>
      }>
    }
    const assistant = result.messages.find((m) => m.role === 'assistant')
    const toolCallBlock = assistant?.content.find((b) => b.type === 'toolCall')
    expect(toolCallBlock).toBeDefined()
    expect(toolCallBlock?.name).toBe('bash')
    expect(toolCallBlock?.id).toBe('tc-abc')
  })

  it('parses custom_message using outer ISO timestamp (verify typeof timestamp === "string")', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(fixtureRoot, 'simple.jsonl')) as {
      messages: Array<{ role: string; timestamp: unknown }>
    }
    const custom = result.messages.find((m) => m.role === 'custom')
    expect(custom).toBeDefined()
    expect(typeof custom?.timestamp).toBe('string')
  })

  it('returns entryCount equal to total parseable lines in file', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(fixtureRoot, 'simple.jsonl')) as {
      entryCount: number
    }
    // simple.jsonl has 4 lines, all parseable
    expect(result.entryCount).toBe(4)
  })

  it('ToolResultBlock content has no "type" field (only "text")', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(fixtureRoot, 'simple.jsonl')) as {
      messages: Array<{
        role: string
        content: Array<Record<string, unknown>>
      }>
    }
    const tr = result.messages.find((m) => m.role === 'toolResult')
    expect(tr).toBeDefined()
    const block = (tr?.content ?? [])[0]
    expect(block).toBeDefined()
    expect(block).toHaveProperty('text')
    expect(block).not.toHaveProperty('type')
  })
})

// ─── getAgentSessions ─────────────────────────────────────────────────────

describe('getAgentSessions', () => {
  it('returns empty array when manifest has no members', async () => {
    const manifest = {
      charter: 'test',
      run_id: 'run-1',
      kind: 'team',
      members: [],
    }
    const { getAgentSessions } = await sessions()
    const result = getAgentSessions(manifest)
    expect(result).toEqual([])
  })

  it('returns empty array when member has no session_file field', async () => {
    const manifest = {
      charter: 'test',
      run_id: 'run-1',
      kind: 'team',
      members: [
        {
          cname: 'coordinator',
          agent: 'my-coordinator',
          role: 'coordinator',
          model: 'claude-opus-4-5',
          // no session_file
        },
      ],
    }
    const { getAgentSessions } = await sessions()
    const result = getAgentSessions(manifest)
    expect(result).toEqual([])
  })

  it('returns empty array when session_file does not resolve to an existing file', async () => {
    const manifest = {
      charter: 'test',
      run_id: 'run-1',
      kind: 'team',
      members: [
        {
          cname: 'coordinator',
          agent: 'my-coordinator',
          role: 'coordinator',
          model: 'claude-opus-4-5',
          session_file: '/nonexistent/path/that/does/not/exist.jsonl',
        },
      ],
    }
    const { getAgentSessions } = await sessions()
    const result = getAgentSessions(manifest)
    expect(result).toEqual([])
  })

  it('returns AgentSession with correct cname/agentName/role/model from manifest member', async () => {
    const sessionFile = path.join(root, 'agent-session.jsonl')
    fs.writeFileSync(
      sessionFile,
      JSON.stringify({
        id: 'e1',
        parentId: null,
        type: 'message',
        role: 'user',
        content: [{ type: 'text', text: 'hello' }],
        timestamp: 1000,
      })
    )
    const manifest = {
      charter: 'test',
      run_id: 'run-1',
      kind: 'team',
      members: [
        {
          cname: 'nextjs-coordinator',
          agent: 'nextjs-coordinator',
          role: 'coordinator',
          model: 'claude-opus-4-5',
          session_file: sessionFile,
        },
      ],
    }
    const { getAgentSessions } = await sessions()
    const result = getAgentSessions(manifest) as Array<{
      cname: string
      agentName: string
      role: string
      model: string | null
    }>
    expect(result).toHaveLength(1)
    expect(result[0].cname).toBe('nextjs-coordinator')
    expect(result[0].agentName).toBe('nextjs-coordinator')
    expect(result[0].role).toBe('coordinator')
    expect(result[0].model).toBe('claude-opus-4-5')
  })
})

// ─── parseSessionFile — file-not-found path ───────────────────────────────

describe('parseSessionFile — file not found', () => {
  it('returns empty result when the file does not exist', async () => {
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(path.join(root, 'nonexistent-file.jsonl')) as {
      messages: unknown[]
      entryCount: number
    }
    expect(result.messages).toEqual([])
    expect(result.entryCount).toBe(0)
  })
})

// ─── getAgentSession ──────────────────────────────────────────────────────

describe('getAgentSession', () => {
  function makeManifestDir(charter: string, runId: string): string {
    const dir = path.join(root, charter, runId, 'session')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  it('returns null when resolving the run directory throws an unexpected filesystem error', async () => {
    vi.doMock('@/lib/data/pathSafety', async () => {
      const actual = await vi.importActual<typeof import('@/lib/data/pathSafety')>('@/lib/data/pathSafety')
      return { ...actual, resolveRunDir: () => { throw new Error('disk unavailable') } }
    })
    const { getAgentSession } = await sessions()
    expect(getAgentSession('charter', 'run', 'agent')).toBeNull()
    vi.doUnmock('@/lib/data/pathSafety')
  })

  it('returns null when manifest.json contains malformed JSON', async () => {
    const dir = makeManifestDir('malformed', 'run')
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{malformed')
    const { getAgentSession } = await sessions()
    expect(getAgentSession('malformed', 'run', 'agent')).toBeNull()
  })

  it('returns null when manifest.json does not exist at the expected path', async () => {
    const { getAgentSession } = await sessions()
    // AGENT_TEAMS_DIR is set to root, no manifest exists
    const result = getAgentSession('no-charter', 'no-run', 'coordinator')
    expect(result).toBeNull()
  })

  it('returns null when manifest.json is not a JSON object', async () => {
    const dir = makeManifestDir('c1', 'r1')
    fs.writeFileSync(path.join(dir, 'manifest.json'), '["not", "an", "object"]')
    const { getAgentSession } = await sessions()
    expect(getAgentSession('c1', 'r1', 'coordinator')).toBeNull()
  })

  it('returns null when manifest.json has no members array', async () => {
    const dir = makeManifestDir('c2', 'r2')
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ charter: 'c2' }))
    const { getAgentSession } = await sessions()
    expect(getAgentSession('c2', 'r2', 'coordinator')).toBeNull()
  })

  it('returns null when cname is not in the members list', async () => {
    const dir = makeManifestDir('c3', 'r3')
    fs.writeFileSync(
      path.join(dir, 'manifest.json'),
      JSON.stringify({
        members: [
          { cname: 'other-agent', agent: 'other-agent', role: 'specialist', model: null },
        ],
      })
    )
    const { getAgentSession } = await sessions()
    expect(getAgentSession('c3', 'r3', 'coordinator')).toBeNull()
  })

  it('returns null when member exists but has no session_file', async () => {
    const dir = makeManifestDir('c4', 'r4')
    fs.writeFileSync(
      path.join(dir, 'manifest.json'),
      JSON.stringify({
        members: [
          { cname: 'coordinator', agent: 'my-coordinator', role: 'coordinator', model: null },
        ],
      })
    )
    const { getAgentSession } = await sessions()
    expect(getAgentSession('c4', 'r4', 'coordinator')).toBeNull()
  })

  it('returns null when session_file does not resolve to an existing file', async () => {
    const dir = makeManifestDir('c5', 'r5')
    fs.writeFileSync(
      path.join(dir, 'manifest.json'),
      JSON.stringify({
        members: [
          {
            cname: 'coordinator',
            agent: 'my-coordinator',
            role: 'coordinator',
            model: null,
            session_file: '/nonexistent/path/session.jsonl',
          },
        ],
      })
    )
    const { getAgentSession } = await sessions()
    expect(getAgentSession('c5', 'r5', 'coordinator')).toBeNull()
  })

  it('returns AgentSession with correct fields when manifest and session file both exist', async () => {
    const dir = makeManifestDir('c6', 'r6')
    const sessionFile = path.join(root, 'c6-coordinator-session.jsonl')
    fs.writeFileSync(
      sessionFile,
      JSON.stringify({
        id: 's1',
        parentId: null,
        type: 'message',
        role: 'user',
        content: [{ type: 'text', text: 'start' }],
        timestamp: 1000,
      })
    )
    fs.writeFileSync(
      path.join(dir, 'manifest.json'),
      JSON.stringify({
        members: [
          {
            cname: 'coord-bot',
            agent: 'my-coord',
            role: 'coordinator',
            model: 'claude-opus-4-5',
            session_file: sessionFile,
          },
        ],
      })
    )
    const { getAgentSession } = await sessions()
    const result = getAgentSession('c6', 'r6', 'coord-bot') as {
      cname: string
      agentName: string
      role: string
      model: string | null
      messages: unknown[]
      entryCount: number
    } | null
    expect(result).not.toBeNull()
    expect(result?.cname).toBe('coord-bot')
    expect(result?.agentName).toBe('my-coord')
    expect(result?.role).toBe('coordinator')
    expect(result?.model).toBe('claude-opus-4-5')
    expect(result?.messages.length).toBe(1)
    expect(result?.entryCount).toBe(1)
  })
})

describe('session cost aggregation edge cases', () => {
  it('deduplicates member references and ignores malformed or non-positive usage records', async () => {
    const sessionDir = path.join(root, 'session')
    fs.mkdirSync(sessionDir)
    fs.writeFileSync(path.join(sessionDir, 'worker.jsonl'), [
      JSON.stringify({ type: 'message', message: { usage: { cost: { total: 2.5 } } } }),
      JSON.stringify({ type: 'message', message: { usage: { cost: { total: -1 } } } }),
      JSON.stringify({ type: 'message', message: { usage: { cost: { total: 'bad' } } } }),
      '{bad json',
      JSON.stringify({ type: 'other', message: { usage: { cost: { total: 10 } } } }),
    ].join('\n'))
    fs.writeFileSync(path.join(sessionDir, 'empty.jsonl'), '')
    const { getMemberSessionCosts, aggregateSessionCosts } = await sessions()
    const manifest = { members: [
      { cname: 'worker', agent: 'worker-agent', role: 'specialist', session_file: 'worker.jsonl' },
      { cname: 'worker', agent: 'worker-agent', role: 'specialist', session_file: 'worker.jsonl' },
      { cname: 'empty', agent: 'empty-agent', role: 'specialist', session_file: 'empty.jsonl' },
      { cname: 'unsafe', agent: 'unsafe-agent', role: 'specialist', session_file: '../outside.jsonl' },
      { cname: 'nul', agent: 'nul-agent', role: 'specialist', session_file: 'bad\0.jsonl' },
    ] }
    expect(getMemberSessionCosts(manifest, sessionDir)).toEqual(new Map([['worker', 2.5], ['empty', 0]]))
    expect(aggregateSessionCosts(manifest, sessionDir)).toBe(2.5)
  })

  it('returns undefined aggregate cost when no member has a readable usable cost', async () => {
    const { getMemberSessionCosts, aggregateSessionCosts } = await sessions()
    const manifest = { members: [{ cname: 'missing', agent: 'missing-agent', role: 'specialist', session_file: 'missing.jsonl' }] }
    expect(getMemberSessionCosts(manifest, root)).toEqual(new Map())
    expect(aggregateSessionCosts(manifest, root)).toBeUndefined()
  })

  it('parses unsupported roles and malformed content into safe empty message fields', async () => {
    const file = path.join(root, 'unsupported.jsonl')
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'message', role: 'system', content: 'hidden', timestamp: 'bad' }),
      JSON.stringify({ type: 'message', role: 'user', content: [{ type: 'image', url: 'x' }], timestamp: 'bad' }),
      JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'toolCall', id: 1, name: 'bad' }, { type: 'thinking', thinking: 2 }], timestamp: 'bad' }),
      JSON.stringify({ type: 'custom_message', content: 2, display: false, timestamp: 4 }),
      JSON.stringify({ type: 'toolResult', content: [{ text: 'ok' }], timestamp: 'bad' }),
    ].join('\n'))
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as { messages: Array<Record<string, unknown>> }
    expect(result.messages.map((item) => item.role)).toEqual(['user', 'assistant', 'toolResult'])
    expect(result.messages[0]?.content).toEqual([])
    expect(result.messages[1]?.content).toEqual([])
    expect(result.messages[2]?.timestamp).toBeNaN()
  })

  it('parses nested and flat message formats with every supported content block', async () => {
    const file = path.join(root, 'all-blocks.jsonl')
    fs.writeFileSync(file, [
      JSON.stringify({ id: 'u', type: 'message', message: { role: 'user', content: 'flat text', timestamp: 1 } }),
      JSON.stringify({ id: 'a', parentId: 'u', type: 'message', message: { role: 'assistant', model: 'model', stopReason: 'done', content: [
        { type: 'text', text: 'answer' }, { type: 'thinking', thinking: 'thought' }, { type: 'toolCall', id: 'tool-1', name: 'read', arguments: { path: '/tmp' } }, { type: 'toolCall', id: 'tool-2', name: 'write', arguments: [] },
      ], timestamp: 2 } }),
      JSON.stringify({ id: 'c', parentId: 'a', type: 'custom_message', customType: 'event', content: 'custom', display: true, details: { ok: true }, timestamp: '2026-01-01' }),
      JSON.stringify({ id: 't', parentId: 'c', type: 'toolResult', toolCallId: 'tool-1', toolName: 'read', content: [{ text: 'one' }, { text: 2 }], isError: false, timestamp: 3 }),
    ].join('\n'))
    const { parseSessionFile } = await sessions()
    const result = parseSessionFile(file) as { messages: Array<Record<string, unknown>> }
    expect(result.messages.map((item) => item.role)).toEqual(['user', 'assistant', 'custom', 'toolResult'])
    expect(result.messages[0]?.content).toBe('flat text')
    expect(result.messages[1]?.model).toBe('model')
    expect(result.messages[1]?.content).toHaveLength(4)
    expect(result.messages[2]?.details).toEqual({ ok: true })
    expect(result.messages[3]?.content).toEqual([{ text: 'one' }])
  })

  it('rejects unsafe session paths and symlink references for direct and fallback locations', async () => {
    const target = path.join(root, 'target.jsonl')
    fs.writeFileSync(target, '')
    const link = path.join(root, 'link.jsonl')
    fs.symlinkSync(target, link)
    process.env.PI_SESSIONS_DIR = path.join(root, 'pi')
    fs.mkdirSync(path.join(root, 'pi', 'slug'), { recursive: true })
    fs.writeFileSync(path.join(root, 'pi', 'slug', 'safe.jsonl'), '')
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath(link)).toBeNull()
    expect(resolveSessionFilePath('/home/.config/pi/sessions/slug/../bad.jsonl')).toBeNull()
    expect(resolveSessionFilePath('/home/.config/pi/sessions/slug//bad.jsonl')).toBeNull()
    expect(resolveSessionFilePath('/home/.config/pi/sessions/slug/safe.jsonl')).toContain('/pi/slug/safe.jsonl')
  })
})
