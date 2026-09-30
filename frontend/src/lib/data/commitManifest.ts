import 'server-only'
import fs from 'node:fs'
import path from 'node:path'

export const MAX_COMMIT_MANIFEST_BYTES = 16 * 1024 * 1024

/** Read a bounded, regular manifest without following a final-component symlink. */
export function readCommitManifest(runDir: string, manifestPath: string): unknown {
  const runRoot = path.resolve(runDir)
  const manifestAbsolute = path.resolve(manifestPath)
  const relative = path.relative(runRoot, manifestAbsolute)
  if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) throw new Error('Invalid manifest location')
  const runReal = fs.realpathSync(runRoot)
  const manifestReal = fs.realpathSync(manifestAbsolute)
  const realRelative = path.relative(runReal, manifestReal)
  if (!realRelative || realRelative.startsWith('..' + path.sep) || realRelative === '..' || path.isAbsolute(realRelative)) throw new Error('Invalid manifest location')
  let current = runRoot
  for (const component of relative.split(path.sep)) {
    current = path.join(current, component)
    const stat = fs.lstatSync(current)
    const last = current === path.resolve(manifestPath)
    if (stat.isSymbolicLink() || (last ? !stat.isFile() : !stat.isDirectory())) throw new Error('Invalid manifest file')
  }
  const before = fs.lstatSync(manifestPath)
  if (before.size > MAX_COMMIT_MANIFEST_BYTES) throw new Error('Manifest exceeds size limit')
  const fd = fs.openSync(manifestPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size > MAX_COMMIT_MANIFEST_BYTES) throw new Error('Manifest exceeds size limit')
    const text = fs.readFileSync(fd, 'utf8')
    if (Buffer.byteLength(text, 'utf8') > MAX_COMMIT_MANIFEST_BYTES) throw new Error('Manifest exceeds size limit')
    return JSON.parse(text) as unknown
  } finally { fs.closeSync(fd) }
}
