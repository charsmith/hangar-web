import { NextResponse } from 'next/server'
import { getStats } from '@/lib/data/runs'

export const dynamic = 'force-dynamic'

export function GET() {
  try {
    const stats = getStats()
    return NextResponse.json(stats)
  } catch (err) {
    console.error('[/api/v0/stats]', err)
    return NextResponse.json({ error: 'Failed to load stats' }, { status: 500 })
  }
}
