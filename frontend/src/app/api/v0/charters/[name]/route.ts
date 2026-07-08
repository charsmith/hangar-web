import { NextRequest, NextResponse } from 'next/server'
import { getCharter } from '@/lib/data/charters'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  return params.then(({ name }) => {
    try {
      const charter = getCharter(name)
      if (!charter) {
        return NextResponse.json({ error: 'Charter not found' }, { status: 404 })
      }
      return NextResponse.json(charter)
    } catch (err) {
      console.error(`[/api/v0/charters/${name}]`, err)
      return NextResponse.json({ error: 'Failed to load charter' }, { status: 500 })
    }
  })
}
