import { Skeleton } from '@/components/ui/SkeletonCard'

export default function DashboardPageSkeleton() {
  return (
    <div data-testid="dashboard-skeleton" aria-busy="true" className="space-y-6 p-6 animate-pulse">
      <div><Skeleton className="h-7 w-32" /><Skeleton className="mt-2 h-4 w-64" /></div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-24" />)}</div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /></div>
      <Skeleton className="h-48" />
    </div>
  )
}
