import { Suspense } from 'react'
import DashboardContent from '@/components/dashboard/DashboardContent'
import DashboardPageSkeleton from '@/components/dashboard/DashboardPageSkeleton'
import { SkeletonCard } from '@/components/ui/SkeletonCard'
import CharterBuilderLaunchGate from '@/components/runtime/CharterBuilderLaunchGate'

export const dynamic = 'force-dynamic'

export default function DashboardPage() {
  return (
    <Suspense fallback={<div data-testid="dashboard-skeleton"><DashboardPageSkeleton /></div>}>
      <Suspense fallback={<SkeletonCard />}>
        <CharterBuilderLaunchGate />
      </Suspense>
      <DashboardContent />
    </Suspense>
  )
}
