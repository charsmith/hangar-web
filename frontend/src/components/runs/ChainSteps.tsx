'use client'
import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { ChainRunStep } from '@/lib/types/run'
import { cn } from '@/lib/utils'
function Step({ step }: { step: ChainRunStep }) {
  const [open, setOpen] = useState(false)
  const id = `${useId().replace(/:/g, '')}-step-${step.step}-output`
  return (
    <li className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-medium text-zinc-100">{step.agent ?? `Inline step ${step.step}`}</p>
          <p className="text-xs text-zinc-400">
            Step {step.step}
            {step.model ? ` · ${step.model}` : ''}
            {step.cost != null ? ` · $${step.cost.toFixed(4)}` : ''}
          </p>
        </div>
        <span className="rounded-full border border-white/10 px-2 py-0.5 text-xs text-zinc-300">
          {step.status}
        </span>
      </div>
      {step.output ? (
        <>
          <button
            type="button"
            aria-label={`Output for step ${step.step}`}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((value) => !value)}
            className="mt-3 inline-flex items-center gap-1 rounded px-2 py-1 text-sm text-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          >
            <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
            Output
          </button>
          <div
            id={id}
            hidden={!open}
            className="mt-2 whitespace-pre-wrap rounded bg-black/20 p-3 text-sm text-zinc-300"
          >
            {step.output}
          </div>
        </>
      ) : null}
    </li>
  )
}
export function ChainSteps({ steps }: { steps: readonly ChainRunStep[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step) => (
        <Step key={step.step} step={step} />
      ))}
    </ol>
  )
}
