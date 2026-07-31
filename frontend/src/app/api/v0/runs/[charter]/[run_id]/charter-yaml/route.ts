import { validatePathParams } from '@/lib/api/pathParams'
import { NextRequest, NextResponse } from 'next/server'
import { getRun } from '@/lib/data/runs'
import { getCharterAtCommit, getCharter } from '@/lib/data/charters'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ charter: string; run_id: string }> }
) {
  return params.then(({ charter, run_id }) => {
    if (!validatePathParams([charter, run_id])) return NextResponse.json({ error: 'Invalid path parameters' }, { status: 400 })
    try {
      const run = getRun(charter, run_id)
      if (!run) return NextResponse.json({ error: 'Run not found' }, { status: 404 })

      // Try historical version at commit first
      if (run.charter_commit) {
        const historical = getCharterAtCommit(charter, run.charter_commit)
        if (historical) {
          return NextResponse.json({ content: historical, commit: run.charter_commit, isHistorical: true })
        }
      }

      // Fall back to current charter file
      const current = getCharter(charter)
      if (!current) return NextResponse.json({ error: 'Charter not found' }, { status: 404 })
      return NextResponse.json({ content: current.raw, commit: null, isHistorical: false })
    } catch (err) {
      console.error(`[charter-yaml]`, err)
      return NextResponse.json({ error: 'Failed to load charter' }, { status: 500 })
    }
  })
}
