import 'server-only'
import fs from 'fs'
import path from 'path'

export class PathSafetyError extends Error {
  constructor(message = 'Unsafe path') { super(message); this.name = 'PathSafetyError' }
}
export type PathComponent = string
export type ContainedPath = string

export function assertSafeComponent(value: string, label: string): void {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) || value === '.' || value === '..') {
    throw new PathSafetyError(`Unsafe ${label}`)
  }
}
function assertRoot(root: string): string {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new PathSafetyError()
  return path.resolve(root)
}
export function resolveContainedPath(root: string, components: readonly string[], options?: { allowMissing?: boolean }): ContainedPath {
  const base = assertRoot(root)
  components.forEach((component, i) => assertSafeComponent(component, `path component ${i}`))
  const target = path.resolve(base, ...components)
  const relative = path.relative(base, target)
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new PathSafetyError()
  if (options?.allowMissing === false && !fs.existsSync(target)) throw new PathSafetyError()
  return target
}
export function resolveExistingContainedPath(root: string, components: readonly string[]): ContainedPath {
  const target = resolveContainedPath(root, components)
  let current = assertRoot(root)
  for (const component of components) {
    current = path.join(current, component)
    let stat: fs.Stats
    try { stat = fs.lstatSync(current) } catch { throw new PathSafetyError() }
    if (stat.isSymbolicLink()) throw new PathSafetyError()
  }
  return target
}
export function resolveRunDir(teamsDir: string, charter: string, runId: string): ContainedPath {
  const target = resolveContainedPath(teamsDir, [charter, runId])
  if (fs.existsSync(target)) {
    let stat: fs.Stats
    try { stat = fs.lstatSync(target) } catch { throw new PathSafetyError() }
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new PathSafetyError()
  }
  return target
}
export function resolveRunFile(teamsDir: string, charter: string, runId: string, filename: string): ContainedPath {
  const run = resolveRunDir(teamsDir, charter, runId)
  const parts = filename.split('/')
  if (filename.includes('\\') || parts.length === 0) throw new PathSafetyError()
  return resolveContainedPath(run, parts)
}
