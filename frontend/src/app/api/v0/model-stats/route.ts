import { NextRequest, NextResponse } from 'next/server'
import { getModelStats } from '@/lib/data/models'
import { DEFAULT_DASHBOARD_WINDOW, isDashboardWindow } from '@/lib/utils/dashboardWindow'
import type { DashboardWindow } from '@/lib/types/run'

export const dynamic = 'force-dynamic'

function parseWindow(request: NextRequest): DashboardWindow | null {
  const values = request.nextUrl.searchParams.getAll('window')
  if (values.length > 1) return null
  if (values.length === 0) return DEFAULT_DASHBOARD_WINDOW
  const value = values[0]
  if (value === 'all') return 'all'
  if (value !== '7' && value !== '14' && value !== '30') return null
  const parsed = Number(value)
  return isDashboardWindow(parsed) ? parsed : null
}

export function GET(request: NextRequest): NextResponse {
  const window = parseWindow(request)
  if (window === null) return NextResponse.json({ error: 'Invalid window' }, { status: 400 })
  try {
    return NextResponse.json(getModelStats(window))
  } catch (err) {
    console.error('[/api/v0/model-stats]', err)
    return NextResponse.json({ error: 'Failed to load model stats' }, { status: 500 })
  }
}
