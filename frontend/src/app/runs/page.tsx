import { Suspense } from 'react'
import RunsPageContent from '@/components/runs/RunsPageContent'
import RunsPageSkeleton from '@/components/runs/RunsPageSkeleton'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import CharterBuilderLaunchGate from '@/components/runtime/CharterBuilderLaunchGate'

export const dynamic = 'force-dynamic'

export default function RunsPage() {
  return (
    <Suspense fallback={<RunsPageSkeleton />}>
      <Suspense fallback={<SkeletonCard />}>
        <CharterBuilderLaunchGate />
      </Suspense>
      <Suspense fallback={<RunsPageSkeleton />}>
        <RunsPageContent />
      </Suspense>
    </Suspense>
  )
}
