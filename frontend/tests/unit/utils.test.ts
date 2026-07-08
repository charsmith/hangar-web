import { describe, it, expect } from 'vitest'
import {
  cn,
  formatCost,
  formatDurationMs,
  truncate,
  shortRunId,
  formatTokens,
  timeAgo,
} from '@/lib/utils'

describe('cn', () => {
  it('merges class names', () => {
    expect(cn('foo', 'bar')).toBe('foo bar')
  })
  it('handles conditional classes', () => {
    expect(cn('foo', false && 'bar', 'baz')).toBe('foo baz')
  })
  it('resolves tailwind conflicts', () => {
    // tailwind-merge should deduplicate conflicting classes
    expect(cn('p-4', 'p-8')).toBe('p-8')
  })
})

describe('formatCost', () => {
  it('formats zero', () => {
    expect(formatCost(0)).toBe('$0.00')
  })
  it('formats sub-cent', () => {
    expect(formatCost(0.001)).toBe('<$0.01')
  })
  it('formats normal values', () => {
    expect(formatCost(1.234)).toBe('$1.23')
    expect(formatCost(10)).toBe('$10.00')
  })
})

describe('formatDurationMs', () => {
  it('formats milliseconds', () => {
    expect(formatDurationMs(500)).toBe('500ms')
  })
  it('formats seconds', () => {
    expect(formatDurationMs(5500)).toBe('5.5s')
  })
  it('formats minutes', () => {
    expect(formatDurationMs(90_000)).toBe('1m 30s')
  })
  it('formats hours', () => {
    expect(formatDurationMs(3_661_000)).toBe('1h 1m')
  })
})

describe('truncate', () => {
  it('passes through short strings', () => {
    expect(truncate('hello', 10)).toBe('hello')
  })
  it('truncates long strings', () => {
    const result = truncate('hello world foo bar', 10)
    expect(result.length).toBe(10)
    expect(result.endsWith('…')).toBe(true)
  })
  it('handles exact length', () => {
    expect(truncate('hello', 5)).toBe('hello')
  })
})

describe('shortRunId', () => {
  it('returns first 8 chars', () => {
    expect(shortRunId('abc123def456')).toBe('abc123de')
  })
  it('handles short ids', () => {
    expect(shortRunId('abc')).toBe('abc')
  })
})

describe('formatTokens', () => {
  it('formats small numbers as-is', () => {
    expect(formatTokens(999)).toBe('999')
  })
  it('formats thousands as k', () => {
    expect(formatTokens(1500)).toBe('1.5k')
  })
  it('formats millions as M', () => {
    expect(formatTokens(1_500_000)).toBe('1.50M')
  })
})

describe('timeAgo', () => {
  it('formats seconds ago', () => {
    const iso = new Date(Date.now() - 30_000).toISOString()
    expect(timeAgo(iso)).toMatch(/\d+s ago/)
  })
  it('formats minutes ago', () => {
    const iso = new Date(Date.now() - 5 * 60_000).toISOString()
    expect(timeAgo(iso)).toMatch(/\d+m ago/)
  })
  it('formats hours ago', () => {
    const iso = new Date(Date.now() - 3 * 3_600_000).toISOString()
    expect(timeAgo(iso)).toMatch(/\d+h ago/)
  })
  it('formats days ago', () => {
    const iso = new Date(Date.now() - 2 * 86_400_000).toISOString()
    expect(timeAgo(iso)).toMatch(/\d+d ago/)
  })
})
