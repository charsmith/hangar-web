import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
let root: string
const originalEnv = { ...process.env }

beforeEach(() => {
  vi.resetModules()
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hangar-session-security-'))
  process.env.AGENT_TEAMS_DIR = root
  delete process.env.PI_SESSIONS_DIR
})
afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
})

async function sessions() {
  return import('@/lib/data/sessions') as Promise<Record<string, (...args: unknown[]) => unknown>>
}
function jsonl(file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ type: 'message', role: 'user', content: 'hello', timestamp: 1 }) + '\n')
}
function manifest(run: string, sessionFile: string) {
  const dir = path.join(root, 'charter', run, 'session')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    members: [{ cname: 'worker', agent: 'worker', role: 'specialist', session_file: sessionFile }],
  }))
}

describe('session path containment', () => {
  it('loads a safe relative member session file under the run session directory', async () => {
    const file = path.join(root, 'charter', 'run', 'session', 'worker.jsonl')
    jsonl(file); manifest('run', 'worker.jsonl')
    const { getAgentSession } = await sessions()
    expect(getAgentSession('charter', 'run', 'worker')).toMatchObject({ cname: 'worker', entryCount: 1 })
  })

  it.each(['../outside.jsonl', '../../outside.jsonl', '/tmp/absolute.jsonl'])('rejects member session path %s', async (sessionFile) => {
    const outside = path.join(root, 'outside.jsonl'); jsonl(outside); manifest('run', sessionFile)
    const { getAgentSession } = await sessions()
    expect(getAgentSession('charter', 'run', 'worker')).toBeNull()
  })

  it('rejects a symlinked relative session file and a symlink targeting outside the run session', async () => {
    const outside = path.join(root, 'outside.jsonl'); jsonl(outside)
    const link = path.join(root, 'charter', 'run', 'session', 'worker.jsonl')
    fs.mkdirSync(path.dirname(link), { recursive: true }); fs.symlinkSync(outside, link); manifest('run', 'worker.jsonl')
    const { getAgentSession } = await sessions()
    expect(getAgentSession('charter', 'run', 'worker')).toBeNull()
  })

  it('retains the absolute legacy session-file branch when the file exists and is not a symlink', async () => {
    const legacy = path.join(root, 'legacy.jsonl'); jsonl(legacy); manifest('run', legacy)
    const { getAgentSession } = await sessions()
    expect(getAgentSession('charter', 'run', 'worker')).toMatchObject({ entryCount: 1 })
  })
})

describe('PI_SESSIONS_DIR remapping safety', () => {
  it('remaps a valid absolute legacy path into PI_SESSIONS_DIR', async () => {
    const pi = path.join(root, 'pi'); const file = path.join(pi, 'slug', 'chat.jsonl'); jsonl(file)
    process.env.PI_SESSIONS_DIR = pi
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath('/old/pi/sessions/slug/chat.jsonl')).toBe(file)
  })

  it.each(['/old/pi/sessions/../escape.jsonl', '/old/pi/sessions//absolute.jsonl'])('rejects traversal or absolute remap suffix %s', async (input) => {
    process.env.PI_SESSIONS_DIR = path.join(root, 'pi')
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath(input)).toBeNull()
  })

  it('rejects a symlink in the remapped PI_SESSIONS_DIR target', async () => {
    const pi = path.join(root, 'pi'); const outside = path.join(root, 'outside.jsonl'); jsonl(outside)
    fs.mkdirSync(path.join(pi, 'slug'), { recursive: true }); fs.symlinkSync(outside, path.join(pi, 'slug', 'chat.jsonl'))
    process.env.PI_SESSIONS_DIR = pi
    const { resolveSessionFilePath } = await sessions()
    expect(resolveSessionFilePath('/old/pi/sessions/slug/chat.jsonl')).toBeNull()
  })
})
