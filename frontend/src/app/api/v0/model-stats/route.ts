import { NextResponse } from 'next/server'
import { getModelStats } from '@/lib/data/models'

export const dynamic = 'force-dynamic'

export function GET(): NextResponse {
  try {
    return NextResponse.json(getModelStats())
  } catch (err) {
    console.error('[/api/v0/model-stats]', err)
    return NextResponse.json({ error: 'Failed to load model stats' }, { status: 500 })
  }
}
