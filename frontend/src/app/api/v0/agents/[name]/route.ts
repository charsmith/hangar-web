import { NextRequest, NextResponse } from 'next/server'
import { getAgent } from '@/lib/data/charters'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  return params.then(({ name }) => {
    try {
      const agent = getAgent(name)
      if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
      return NextResponse.json(agent)
    } catch (err) {
      console.error(`[/api/v0/agents/${name}]`, err)
      return NextResponse.json({ error: 'Failed to load agent' }, { status: 500 })
    }
  })
}
