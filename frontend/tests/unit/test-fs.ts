import fs from 'fs'
import os from 'os'
import path from 'path'

export const fixtureRoot = path.resolve(__dirname, '../fixtures')

export function tempDir(prefix = 'hangar-web-test-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

export function copyDirectory(source: string, destination: string): void {
  fs.mkdirSync(destination, { recursive: true })
  fs.cpSync(source, destination, { recursive: true })
}

export function installRunFixtures(root: string): void {
  const charter = path.join(root, 'fixture-charter')
  copyDirectory(path.join(fixtureRoot, 'runs'), charter)
}

export function installCatalogFixtures(root: string): { hangar: string; piAgents: string } {
  const hangar = path.join(root, 'hangar')
  const piAgents = path.join(root, 'pi_agents')
  copyDirectory(path.join(fixtureRoot, 'catalog/hangar'), hangar)
  copyDirectory(path.join(fixtureRoot, 'catalog/pi_agents'), piAgents)
  return { hangar, piAgents }
}

export function writeManifest(
  root: string,
  charter: string,
  runId: string,
  value: unknown,
  session = true
): void {
  const directory = path.join(root, charter, runId, ...(session ? ['session'] : []))
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify(value))
}

export function initGitRepo(root: string): void {
  const { execFileSync } = require('child_process') as typeof import('child_process')
  execFileSync('git', ['init', '-q', root])
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Test'])
  execFileSync('git', ['-C', root, 'config', 'user.email', 'test@example.invalid'])
  execFileSync('git', ['-C', root, 'add', '.'])
  execFileSync('git', ['-C', root, 'commit', '-qm', 'fixtures'])
}
