import { NextRequest, NextResponse } from 'next/server'
import { getCharterDeletableInfo } from '@/lib/data/cleanup'

export const dynamic = 'force-dynamic'

export function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  return params.then(({ name }) => {
    try {
      const info = getCharterDeletableInfo(name)
      // Strip internal file paths from the client response
      return NextResponse.json({
        runCount: info.runCount,
        uniqueAgents: info.uniqueAgents.map((a) => ({
          name: a.name,
          repoName: a.repoName,
          canDelete: !!a.gitRoot,
          usedByOthers: a.usedByOthers,
        })),
        sharedAgents: info.sharedAgents.map((a) => ({
          name: a.name,
          usedByOthers: a.usedByOthers,
        })),
        hasCharterFile: !!info.charterFile,
        charterRepoName: info.charterFile?.repoName ?? null,
        canDeleteCharter: !!info.charterFile?.gitRoot,
      })
    } catch (err) {
      console.error('[deletable]', err)
      return NextResponse.json({ error: 'Failed to load deletable info' }, { status: 500 })
    }
  })
}
