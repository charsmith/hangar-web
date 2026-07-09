import { NextRequest, NextResponse } from 'next/server'
import { executeCleanup } from '@/lib/data/cleanup'

export const dynamic = 'force-dynamic'

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params
  try {
    const body = await req.json() as {
      deleteAgents?: string[]
      deleteCharterYaml?: boolean
      commitMessage?: string
    }

    const result = executeCleanup(name, {
      deleteAgents: body.deleteAgents ?? [],
      deleteCharterYaml: body.deleteCharterYaml ?? false,
      commitMessage: body.commitMessage ?? `chore: delete ${name} runs`,
    })

    return NextResponse.json(result)
  } catch (err) {
    console.error(`[DELETE /api/v0/charters/${name}/runs]`, err)
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 })
  }
}
