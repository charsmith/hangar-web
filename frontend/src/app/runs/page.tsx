import { Suspense } from 'react'
import RunsPageContent from '@/components/runs/RunsPageContent'
import RunsPageSkeleton from '@/components/runs/RunsPageSkeleton'

export default function RunsPage() {
  return (
    <Suspense fallback={<RunsPageSkeleton />}>
      <RunsPageContent />
    </Suspense>
  )
}
