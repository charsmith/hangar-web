import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('ETA progress documentation', () => {
  it('documents units, canonical retries, concurrency, precedence, and missing-data behavior', () => {
    const file = path.resolve(process.cwd(), '../docs/eta-progress.md')
    expect(fs.existsSync(file)).toBe(true)
    const documentation = fs.readFileSync(file, 'utf8')
    for (const concept of [
      /active-processing/i,
      /wall.?clock/i,
      /retry/i,
      /concurren/i,
      /normalized.*step|step.*precedence/i,
      /assignee/i,
      /unknown|missing/i,
      /job-duration\.md/i,
    ]) {
      expect(documentation).toMatch(concept)
    }
  })
})
