import { Suspense } from 'react'
import DashboardContent from '@/components/dashboard/DashboardContent'
import DashboardPageSkeleton from '@/components/dashboard/DashboardPageSkeleton'

export default function DashboardPage() {
  return (
    <Suspense fallback={<div data-testid="dashboard-skeleton"><DashboardPageSkeleton /></div>}>
      <DashboardContent />
    </Suspense>
  )
}
