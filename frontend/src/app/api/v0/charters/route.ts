import { NextResponse } from 'next/server'
import { listCharters } from '@/lib/data/charters'

export const dynamic = 'force-dynamic'

export function GET() {
  try {
    const charters = listCharters()
    return NextResponse.json(charters)
  } catch (err) {
    console.error('[/api/v0/charters]', err)
    return NextResponse.json({ error: 'Failed to list charters' }, { status: 500 })
  }
}
