import { Skeleton, SkeletonCard } from '@/components/ui/SkeletonCard'

export default function RunsPageSkeleton() {
  return (
    <div data-testid="runs-page-skeleton" className="p-6 space-y-4">
      <div><h1 className="text-xl font-semibold text-[oklch(0.95_0.005_250)]">Runs</h1><p className="sr-only">Loading runs</p></div>
      <div className="flex gap-3"><Skeleton className="h-9 flex-1" /><Skeleton className="h-9 w-32" /><Skeleton className="h-9 w-32" /></div>
      <SkeletonCard className="h-96" />
    </div>
  )
}
