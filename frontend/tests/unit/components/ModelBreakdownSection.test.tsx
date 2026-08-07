import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'

// ModelBreakdownSection and ModelBreakdownTable live at:
//   @/components/dashboard/ModelBreakdownSection
// (exact path may vary — implementation will confirm)
// useModelStats lives at @/lib/api
//
// All tests here are expected to FAIL until the implementation is written.

const { useModelStats: mockUseModelStats } = vi.hoisted(() => ({
  useModelStats: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, useModelStats: mockUseModelStats }
})

// ─── Fixture helpers ──────────────────────────────────────────────────────────

function makeModel(overrides: Partial<{
  model: string
  cost: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  turns: number
  runs: number
  costShare: number
}> = {}) {
  return {
    model: 'Sonnet 4.6',
    cost: 10,
    inputTokens: 1000,
    outputTokens: 500,
    cacheReadTokens: 100,
    cacheWriteTokens: 50,
    totalTokens: 1650,
    turns: 20,
    runs: 5,
    costShare: 0.5,
    ...overrides,
  }
}

function makeCostByDay(n = 14) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (n - 1 - i))
    return { date: d.toISOString().slice(0, 10), costs: [] as { model: string; cost: number }[] }
  })
}

function loadingState() {
  return { data: undefined, isLoading: true, error: undefined }
}

function dataState(models: ReturnType<typeof makeModel>[], costByDay = makeCostByDay()) {
  return { data: { models, costByDay }, isLoading: false, error: undefined }
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ─── Render states ────────────────────────────────────────────────────────────

describe('ModelBreakdownSection render states', () => {
  it('defaults to fourteen days and passes the typed window to useModelStats', async () => {
    mockUseModelStats.mockReturnValue(dataState([]))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    expect(mockUseModelStats).toHaveBeenCalledWith(14)
  })

  it.each([7, 30] as const)('passes selected %s-day window to useModelStats', async (days) => {
    mockUseModelStats.mockReturnValue(dataState([]))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection window={days} />)
    expect(mockUseModelStats).toHaveBeenCalledWith(days)
  })

  it("passes the All Time window to useModelStats", async () => {
    mockUseModelStats.mockReturnValue(dataState([]))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection window={'all' as never} />)
    expect(mockUseModelStats).toHaveBeenCalledWith('all')
  })

  it('renders an independent model error state instead of suppressing the dashboard', async () => {
    mockUseModelStats.mockReturnValue({ data: undefined, isLoading: false, error: new Error('model load failed') })
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    expect(screen.getByRole('alert')).toHaveTextContent(/model/i)
  })
  it('renders skeleton/loading state (KPI area and chart placeholders present) when isLoading=true', async () => {
    mockUseModelStats.mockReturnValue(loadingState())
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    // Skeleton placeholders are present — any element with animate-pulse or role="status" etc.
    // We check that the section renders something while data is absent
    const skeletons = document.querySelectorAll('[data-testid="model-skeleton"], .animate-pulse, [aria-busy="true"]')
    expect(skeletons.length).toBeGreaterThan(0)
  })

  it('renders an explicit model empty state when data.models is empty', async () => {
    mockUseModelStats.mockReturnValue(dataState([], makeCostByDay()))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    expect(screen.getByText(/no model data/i)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('renders three model name elements in KPI area when top 3 models are present', async () => {
    const models = [
      makeModel({ model: 'Opus 4', cost: 30, costShare: 0.5 }),
      makeModel({ model: 'Sonnet 4.6', cost: 20, costShare: 0.33 }),
      makeModel({ model: 'Haiku 4.5', cost: 10, costShare: 0.17 }),
    ]
    mockUseModelStats.mockReturnValue(dataState(models))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    expect(screen.getByText('Opus 4')).toBeInTheDocument()
    expect(screen.getByText('Sonnet 4.6')).toBeInTheDocument()
    expect(screen.getByText('Haiku 4.5')).toBeInTheDocument()
  })

  it('renders a figure element with aria-label matching "Donut chart" when data is present', async () => {
    const models = [makeModel()]
    const costByDay = makeCostByDay()
    costByDay[costByDay.length - 1].costs = [{ model: 'Sonnet 4.6', cost: 10 }]
    mockUseModelStats.mockReturnValue(dataState(models, costByDay))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    // Find a figure (or container) with aria-label containing "Donut chart" (case-insensitive)
    const donut = screen.queryByRole('figure', { name: /donut chart/i })
      ?? document.querySelector('[aria-label*="Donut"], [aria-label*="donut"]')
    expect(donut).not.toBeNull()
  })

  it('reports the selected window in the stacked model chart accessible label', async () => {
    const models = [makeModel()]
    const costByDay = makeCostByDay(7)
    costByDay.at(-1)!.costs = [{ model: 'Sonnet 4.6', cost: 10 }]
    mockUseModelStats.mockReturnValue(dataState(models, costByDay))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection window={7} />)
    expect(document.querySelector('[aria-label*="7"]')).not.toBeNull()
    expect(document.querySelector('[aria-label*="14"]')).toBeNull()
  })

  it('uses All Time in model headings, empty-state copy, and stacked-chart accessibility text', async () => {
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    mockUseModelStats.mockReturnValue(dataState([], makeCostByDay()))
    render(<ModelBreakdownSection window={'all' as never} />)
    expect(screen.getByText(/no model data for all time/i)).toBeInTheDocument()

    // Render populated data separately to exercise the Recharts accessibility boundary.
    mockUseModelStats.mockReturnValue(dataState([makeModel()], [{ date: '2026-07-20', costs: [{ model: 'Sonnet 4.6', cost: 10 }] }]))
    render(<ModelBreakdownSection window={'all' as never} />)
    expect(document.querySelector('[aria-label*="all time"]')).not.toBeNull()
  })

  it('renders a figure element with aria-label matching "Stacked bar" when data is present', async () => {
    const models = [makeModel()]
    const costByDay = makeCostByDay()
    costByDay[costByDay.length - 1].costs = [{ model: 'Sonnet 4.6', cost: 10 }]
    mockUseModelStats.mockReturnValue(dataState(models, costByDay))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    const stacked = screen.queryByRole('figure', { name: /stacked bar/i })
      ?? document.querySelector('[aria-label*="Stacked bar"], [aria-label*="stacked bar"]')
    expect(stacked).not.toBeNull()
  })

  it('renders model names as cells in the table when data is present', async () => {
    const models = [
      makeModel({ model: 'Opus 4', cost: 20, costShare: 0.6 }),
      makeModel({ model: 'Haiku 4.5', cost: 10, costShare: 0.4 }),
    ]
    mockUseModelStats.mockReturnValue(dataState(models))
    const { ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    render(<ModelBreakdownSection />)
    // Model names should appear in table rows
    const cells = screen.getAllByRole('cell')
    const cellTexts = cells.map((c) => c.textContent)
    expect(cellTexts.some((t) => t?.includes('Opus 4'))).toBe(true)
    expect(cellTexts.some((t) => t?.includes('Haiku 4.5'))).toBe(true)
  })
})

// ─── Table — chain-only models ────────────────────────────────────────────────

describe('ModelBreakdownSection zero-cost models', () => {
  it('preserves nonempty zero-cost rows with zero shares and keeps the table visible', async () => {
    const { buildDisplayModels, ModelBreakdownSection } = await import('@/components/dashboard/ModelBreakdownSection')
    const zero = makeModel({ model: 'No Charge', cost: 0, costShare: 0, runs: 2 })
    expect(buildDisplayModels([zero])).toEqual(expect.arrayContaining([expect.objectContaining({ model: 'No Charge', costShare: 0, runs: 2 })]))
    mockUseModelStats.mockReturnValue(dataState([zero], makeCostByDay(7)))
    render(<ModelBreakdownSection window={7} />)
    expect(screen.getByText(/No Charge/)).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByText(/no data for the last 7 days/i)).toBeInTheDocument()
  })
})

describe('ModelBreakdownTable chain-only models', () => {
  it('ModelBreakdownTable renders "—" in input token cell for a chain-only model (totalTokens === 0) when token view is active', async () => {
    const { ModelBreakdownTable } = await import('@/components/dashboard/ModelBreakdownSection')
    const chainOnlyModel = makeModel({
      model: 'Sonnet 4.6',
      cost: 5,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
      turns: 0,
    })
    render(<ModelBreakdownTable models={[chainOnlyModel]} view="tokens" />)
    // The input token cell should show "—" for chain-only models
    const cells = screen.getAllByRole('cell')
    const dashCells = cells.filter((c) => c.textContent === '—' || c.textContent?.trim() === '—')
    expect(dashCells.length).toBeGreaterThan(0)
  })

  it('ModelBreakdownTable renders "—" in output token cell for a chain-only model when token view is active', async () => {
    const { ModelBreakdownTable } = await import('@/components/dashboard/ModelBreakdownSection')
    const chainOnlyModel = makeModel({
      model: 'Sonnet 4.6',
      cost: 5,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
      turns: 0,
    })
    render(<ModelBreakdownTable models={[chainOnlyModel]} view="tokens" />)
    const cells = screen.getAllByRole('cell')
    // At least two dash cells (input + output columns)
    const dashCells = cells.filter((c) => c.textContent === '—' || c.textContent?.trim() === '—')
    expect(dashCells.length).toBeGreaterThanOrEqual(2)
  })
})

// ─── Table — aria-sort ────────────────────────────────────────────────────────

describe('ModelBreakdownTable aria-sort', () => {
  async function renderTable() {
    const { ModelBreakdownTable } = await import('@/components/dashboard/ModelBreakdownSection')
    const models = [
      makeModel({ model: 'Opus 4', cost: 30, costShare: 0.6 }),
      makeModel({ model: 'Haiku 4.5', cost: 20, costShare: 0.4 }),
    ]
    render(<ModelBreakdownTable models={models} view="cost" />)
  }

  it('ModelBreakdownTable: Cost column header has aria-sort="descending" by default', async () => {
    await renderTable()
    const costHeader = screen.getByRole('columnheader', { name: /cost/i })
    expect(costHeader).toHaveAttribute('aria-sort', 'descending')
  })

  it('ModelBreakdownTable: clicking Cost column header toggles aria-sort to "ascending" then "descending"', async () => {
    await renderTable()
    const costHeader = screen.getByRole('columnheader', { name: /cost/i })
    // Initially descending
    expect(costHeader).toHaveAttribute('aria-sort', 'descending')
    // First click → ascending
    fireEvent.click(costHeader)
    expect(costHeader).toHaveAttribute('aria-sort', 'ascending')
    // Second click → descending again
    fireEvent.click(costHeader)
    expect(costHeader).toHaveAttribute('aria-sort', 'descending')
  })

  it('ModelBreakdownTable: pressing Enter on Cost column header triggers sort change', async () => {
    await renderTable()
    const costHeader = screen.getByRole('columnheader', { name: /cost/i })
    expect(costHeader).toHaveAttribute('aria-sort', 'descending')
    fireEvent.keyDown(costHeader, { key: 'Enter', code: 'Enter' })
    expect(costHeader).toHaveAttribute('aria-sort', 'ascending')
  })

  it('ModelBreakdownTable: pressing Space on Cost column header triggers sort change', async () => {
    await renderTable()
    const costHeader = screen.getByRole('columnheader', { name: /cost/i })
    expect(costHeader).toHaveAttribute('aria-sort', 'descending')
    fireEvent.keyDown(costHeader, { key: ' ', code: 'Space' })
    expect(costHeader).toHaveAttribute('aria-sort', 'ascending')
  })

  it('ModelBreakdownTable: inactive column headers have aria-sort="none"', async () => {
    await renderTable()
    // All column headers that are NOT the active sort column should have aria-sort="none"
    const allHeaders = screen.getAllByRole('columnheader')
    const inactiveHeaders = allHeaders.filter(
      (h) => h.getAttribute('aria-sort') !== 'descending' && h.getAttribute('aria-sort') !== 'ascending'
    )
    for (const h of inactiveHeaders) {
      expect(h).toHaveAttribute('aria-sort', 'none')
    }
  })
})
